import type { Node as PMNode } from 'prosemirror-model';
import { GLYPHS } from './chars';
import { pageText, slim, type Layout } from '../model/layout';
import { FLOATS, HERE } from './here';
import { bookClass, BOOK_PRELUDE } from './book';
import { shims } from './shims';

const R = String.raw;
/** With an author line, odd and even pages differ; IEEEtran prints it only in two-sided papers. */
export const documentClass = (l: Layout, running = '') =>
  l.look === 'book'
    ? bookClass(l)
    : `\\documentclass[journal${running ? ',twoside' : ''}${l.paper === 'a4' ? ',a4paper' : ''}]{IEEEtran}\n`;

const BASE = R`\usepackage[T1]{fontenc}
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
const UL = /\\(ul|strike)x?\{|\\tc(ins|del|par|br|block|row|item)/;
/** Added only when the paper uses them, so plain papers stay plain. Order is fixed. */
const FEATURES: [RegExp, string][] = [
  [
    /\\figgrid\b/,
    R`% \figgrid[line]{height}: in this figure every picture stands in the middle of a cell of this height. A picture without a name is an empty cell.
\newlength{\figcellw}\newlength{\figcellh}\def\fignone{figures/}\let\figpicture\includegraphics
\newcommand{\figgrid}[2][0pt]{\fboxsep0pt\fboxrule#1\setlength{\figcellh}{#2}\addtolength{\figcellh}{-2\fboxrule}%
  \def\includegraphics[width=##1]##2{\begingroup\setlength{\figcellw}{##1}\addtolength{\figcellw}{-2\fboxrule}\def\figname{##2}%
    \def\figcell{\vbox to\figcellh{\vss\hbox to\figcellw{\hss\ifx\figname\fignone\else\figpicture[width=\figcellw,height=\figcellh,keepaspectratio]{##2}\fi\hss}\vss}}%
    \ifdim\fboxrule>0pt\fcolorbox{black!30}{white}{\figcell}\else\figcell\fi\endgroup}}`,
  ],
  [/\\rowcolor/, R`\usepackage{colortbl}`],
  [/\\[bx]?cancel(?![a-z])|\\cancelto/, R`\usepackage{cancel}`],
  [UL, R`\usepackage[normalem]{ulem}`],
  [
    /\\ulx?\{/,
    R`\DeclareRobustCommand{\ul}[1]{\uline{#1}}
\DeclareRobustCommand{\ulx}[1]{\uline{\mbox{#1}}}`,
  ],
  [
    /\\strikex?\{/,
    R`\DeclareRobustCommand{\strike}[1]{\sout{#1}}
\DeclareRobustCommand{\strikex}[1]{\sout{\mbox{#1}}}`,
  ],
  [
    /\\textgk/,
    R`% Greek letters in running text, in a Times face.
\DeclareFontEncoding{LGR}{}{}
\DeclareFontSubstitution{LGR}{Tempora-TLF}{m}{n}
\DeclareRobustCommand{\textgk}[1]{{\fontencoding{LGR}\fontfamily{Tempora-TLF}\selectfont #1}}`,
  ],
  [
    /\\typed[[{]/,
    R`% \typed[shown]{character}: keeps a character the fonts lack, and prints a stand-in.
\DeclareRobustCommand{\typed}[2][?]{#1}`,
  ],
  [
    /\\textascii(grave|acute|dieresis|macron)/,
    R`% Loose accents from the text font itself.
\def\textasciigrave{{\fontencoding{T1}\selectfont\char0}}\def\textasciiacute{{\fontencoding{T1}\selectfont\char1}}
\def\textasciidieresis{{\fontencoding{T1}\selectfont\char4}}\def\textasciimacron{{\fontencoding{T1}\selectfont\char9}}`,
  ],
  [
    /\\emptyline/,
    R`% An empty line between paragraphs, typed with Enter.
\providecommand{\emptyline}{\par\leavevmode}`,
  ],
  [
    /\\shortstart/,
    R`% Room for the large first letter while its paragraph is a single line.
\providecommand{\shortstart}{\par\ifnum\prevgraf<2 \vskip\baselineskip\fi}`,
  ],
  [
    /\\lost(ref|cite)/,
    R`\DeclareRobustCommand{\lostref}[1]{\textbf{??}}
\DeclareRobustCommand{\lostcite}[1]{\textbf{[?]}}`,
  ],
  [
    /\\fsize\{/,
    R`\makeatletter
\DeclareRobustCommand{\fsize}[2]{{\fontsize{#1}{\f@baselineskip}\selectfont #2}}
\makeatother`,
  ],
  [
    /\\begin\{parfmt\}/,
    R`% Paragraph format: align, line (multiple), lead (points), before, after, indent.
\makeatletter
\define@key{pf}{align}{\csname pf@#1\endcsname}
\def\pf@left{\raggedright}\def\pf@center{\centering}\def\pf@right{\raggedleft}\def\pf@justify{}
\define@key{pf}{line}{\baselineskip=#1\baselineskip}
\define@key{pf}{lead}{\baselineskip=#1pt\relax}
\define@key{pf}{auto}{\baselineskip=#1pt\relax}
\define@key{pf}{before}{\vskip #1pt\relax}
\define@key{pf}{after}{\def\pf@after{#1}}
\define@key{pf}{indent}{\parindent=#1pt\relax}
\newenvironment{parfmt}[1]{\par\def\pf@after{0}\setkeys{pf}{#1}\ignorespaces}{\par\ifdim\pf@after pt=0pt\else\vskip\pf@after pt\fi}
\makeatother`,
  ],
  [
    /\\tablelook/,
    R`% \tablelook{design}{header rows}{header columns}{options}: read back by the editor.
\providecommand{\tablelook}[4]{}`,
  ],
  [
    /\\nomgroup\{/,
    R`% \nomgroup{Parameters}: names the symbols below it in the nomenclature.
\makeatletter
\providecommand{\nomgroup}[1]{\par\addvspace{3pt plus 1pt}\item[]\hskip-\leftmargin\parbox[t]{\dimexpr\linewidth+\leftmargin\relax}{\raggedright\textit{#1}\strut}\par\nobreak\@nobreaktrue}
\makeatother`,
  ],
  [/\\tablecont/, R`\providecommand{\tablecont}{\addtocounter{table}{-1}}`],
  [
    /\\tc(ins|del|par|br|block|row|item)/,
    R`% Tracked changes: {author}{date}{text}.
\DeclareRobustCommand{\tcins}[3]{{\color{blue}\uline{#3}}}
\DeclareRobustCommand{\tcinsx}[3]{{\color{blue}#3}}
\makeatletter\DeclareRobustCommand{\tcinsc}[3]{{\color{blue}\let\cite@adjust\@empty\uline{\mbox{#3}}}}\makeatother
\DeclareRobustCommand{\tcdel}[3]{{\color{red}\sout{#3}}}
\DeclareRobustCommand{\tcdelx}[3]{{\color{red}\sout{\mbox{#3}}}}
\providecommand{\tcpar}[3]{}
\providecommand{\tcbr}[3]{}
\providecommand{\tcblock}[3]{}
\providecommand{\tcrow}[3]{\noalign{}}
\providecommand{\tcitem}[3]{}`,
  ],
];
/** Commands the editor draws but LaTeX does not define. */
const COMPAT: Record<string, string> = {
  argmax: R`\operatorname*{arg\,max}`,
  argmin: R`\operatorname*{arg\,min}`,
  bold: R`\mathbf`,
  R: R`\mathbb{R}`,
  N: R`\mathbb{N}`,
  Z: R`\mathbb{Z}`,
  Reals: R`\mathbb{R}`,
  lt: '<',
  gt: '>',
  infin: R`\infty`,
  plusmn: R`\pm`,
  sdot: R`\cdot`,
  ang: R`\angle`,
  empty: R`\emptyset`,
  real: R`\Re`,
  coloneqq: R`\mathrel{:=}`,
  Alpha: R`\mathrm{A}`,
  Beta: R`\mathrm{B}`,
  Epsilon: R`\mathrm{E}`,
  Mu: R`\mathrm{M}`,
  Rho: R`\mathrm{P}`,
  Tau: R`\mathrm{T}`,
  Eta: R`\mathrm{H}`,
  omicron: 'o',
  oiint: R`\oint\!\!\oint`,
  dotsi: R`\cdots`,
  tfrac: '',
};

const SANS = (color: boolean) => {
  const blue = color ? R`\color{paperblue}` : '';
  return R`\makeatletter
${color ? R`\definecolor{paperblue}{rgb}{0,0.263,0.576}` : ''}
\def\papertitle{\sffamily${blue} }
\def\paperauthor{\sffamily\def\IEEEmembership##1{{\itshape ##1}}}
\def\@IEEEheaderstyle{\normalfont\sffamily\scriptsize}
\def\@IEEEfooterstyle{\normalfont\sffamily\scriptsize}
\long\def\@makefntext#1{\parindent 1em\normalfont\sffamily\footnotesize\indent\hbox{\@makefnmark}#1}
\def\abstract{\normalfont\sffamily\parindent 1em\relax\@IEEEabskeysecsize\bfseries\indent\textit{\abstractname}---\relax\@IEEEgobbleleadPARNLSP}
\def\IEEEkeywords{\normalfont\sffamily\parindent 1em\relax\@IEEEabskeysecsize\vspace{1\baselineskip}\bfseries\indent\textit{\IEEEkeywordsname}---\relax\@IEEEgobbleleadPARNLSP}
\def\section{\@startsection{section}{1}{\z@}{3.0ex plus 1.5ex minus 1.5ex}{0.7ex plus 1ex minus 0ex}{\normalfont\sffamily\normalsize\centering\scshape${blue}}}
\def\subsection{\@startsection{subsection}{2}{\z@}{3.5ex plus 1.5ex minus 1.5ex}{0.7ex plus .5ex minus 0ex}{\normalfont\sffamily\normalsize\itshape}}
\long\def\@makecaption#1#2{\ifx\@captype\@IEEEtablestring
\footnotesize\bgroup\par\centering\@IEEEtabletopskipstrut{\normalfont\sffamily\footnotesize #1}\\{\normalfont\sffamily\footnotesize\scshape #2}\par\addvspace{0.5\baselineskip}\egroup\@IEEEtablecaptionsepspace
\else\@IEEEfigurecaptionsepspace\setbox\@tempboxa\hbox{\normalfont\sffamily\footnotesize {#1.}\nobreakspace\nobreakspace #2}%
\ifdim\wd\@tempboxa>\hsize\setbox\@tempboxa\hbox{\normalfont\sffamily\footnotesize {#1.}\nobreakspace\nobreakspace}%
\parbox[t]{\hsize}{\normalfont\sffamily\footnotesize\noindent\unhbox\@tempboxa#2}%
\else\hbox to\hsize{\normalfont\sffamily\footnotesize\box\@tempboxa\hfil}\fi\fi}
\let\paperbio\IEEEbiography\let\paperbionp\IEEEbiographynophoto
\def\IEEEbiography{\def\familydefault{\sfdefault}\paperbio}\def\IEEEbiographynophoto{\def\familydefault{\sfdefault}\paperbionp}
\makeatother`.replace(/\n\n/g, '\n');
};

/** Symbols without a TeX font, drawn from their outline in the size and colour of the text. Only those the paper uses. */
function symbols(all: string): string {
  const used = [...new Set([...all.matchAll(/\\usym\{([0-9A-F]+)\}/g)].map((m) => m[1]))]
    .filter((k) => Object.hasOwn(GLYPHS, k))
    .sort();
  if (!used.length) return '';
  return (
    R`% \usym{code point}: symbols drawn from an outline (DejaVu Sans), because the text fonts lack them.
\makeatletter
\DeclareRobustCommand{\usym}[1]{\csname usym@#1\endcsname}
\def\usymdef#1#2#3{\expandafter\gdef\csname usym@#1\endcsname{\leavevmode\hbox to #2em{\dimen@=.0099626em\pdfliteral{q \strip@pt\dimen@\space 0 0 \strip@pt\dimen@\space 0 0 cm #3 f Q}\vrule width 0pt height .76em depth .12em\hfil}}}
\makeatother
` +
    used
      .map((k) => `\\usymdef{${k}}{${GLYPHS[k][0]}}{${GLYPHS[k][1].replace(/(.{1,900}?[mlch]) /g, '$1\n')}}\n`)
      .join('')
  );
}

function headers(doc: PMNode, l: Layout, esc: (s: string) => string): string {
  const p = pageText(doc),
    low = /\p{Ll}/u.test(p.odd + p.even);
  const keep = low
    ? R`% Headers as typed, not in capitals.
\def\markboth#1#2{\def\leftmark{#1}\def\rightmark{#2}}
`
    : '';
  if (l.pageNum === 'header' && !l.first && !l.footer && !l.firstFooter) return keep;
  const odd = doc.attrs.running ? R`\rightmark` : R`\leftmark`,
    num = l.pageNum === 'header' ? R`\thepage` : '';
  const foot = (t: string) => [t && esc(t), l.pageNum === 'footer' && R`\thepage`].filter(Boolean).join(R`\quad `);
  const f = (t: string) => {
    const x = foot(t);
    return x ? R`\@IEEEfooterstyle\hfil ` + x + R`\hfil` : '';
  };
  return R`% Page headers and footers.
\makeatletter
\def\ps@headings{\def\@oddhead{\hbox{}\@IEEEheaderstyle${odd}\hfil ${num}}\def\@evenhead{\@IEEEheaderstyle ${num}\hfil\leftmark\hbox{}}%
\def\@oddfoot{${f(p.footer)}}\let\@evenfoot\@oddfoot}
\def\ps@IEEEtitlepagestyle{\def\@oddhead{\hbox{}\@IEEEheaderstyle ${esc(p.first)}\hfil ${num}}\let\@evenhead\@oddhead
\def\@oddfoot{${f(p.firstFooter)}}\let\@evenfoot\@oddfoot}
\makeatother
\pagestyle{headings}
${keep}`;
}

/** Characters that the Chinese font has stand in the text as they are; those in \typed are not printed. Underlined and struck text breaks across lines only with CJKulem. */
const chinese = (all: string) =>
  /\p{Script=Han}/u.test(all.replace(/\\typed\{[^{}]*\}/g, ''))
    ? R`% Chinese characters, in the font AR PL SungtiL GB.
\usepackage{CJKutf8}
${UL.test(all) ? '\\makeatletter\\let\\ul@start\\UL@start\\usepackage{CJKulem}\\let\\UL@start\\ul@start\\makeatother % its own version loses a space at the start\n' : ''}\makeatletter\DeclareFontEncoding{C70}{}{}\DeclareFontSubstitution{C70}{gbsn}{m}{n}\input{c70gbsn.fd}\DeclareFontShape{C70}{gbsn}{b}{n}{<-> CJKb * gbsnu}{\CJKbold}\expandafter\let\csname C70+gbsn+x\endcsname\@empty\makeatother
\AtBeginDocument{\begin{CJK}{UTF8}{gbsn}}
\AtEndDocument{\clearpage\end{CJK}}
`
    : '';

export function prelude(doc: PMNode, l: Layout, body: string, esc: (s: string) => string): string {
  const extra: Record<string, unknown> = slim(l),
    pre = (doc.attrs.preamble as string).trim(),
    book = l.look === 'book',
    heads = book ? '' : headers(doc, l, esc);
  const all = body + pre + heads;
  // A book prints no journal line; what the paper had is kept here, for turning it back into one.
  const line = [doc.attrs.journal, doc.attrs.issue, doc.attrs.running] as string[];
  if (book && line.some(Boolean)) extra.paperHead = line;
  const alg = [
    /\\begin\{algorithm\*?\}/.test(body) && !/\{[^}]*\balgorithm(2e)?\b[^}]*\}/.test(pre) && 'algorithm',
    /\\begin\{algorithmic\}/.test(body) &&
      !/algorithmic|algpseudocode|algcompatible|algorithm2e/.test(pre) &&
      (/\\(State|If|For|While|Function|Procedure|Require|Ensure)\b/.test(body) ? 'algpseudocode' : 'algorithmic'),
  ]
    .filter(Boolean)
    .map((p) => `\\usepackage{${p}}\n`)
    .join('');
  const compat = Object.entries(COMPAT)
    // siunitx has an \ang of its own, and stops when there is one already.
    .filter(([k]) => k !== 'ang' || !/\{[^}]*siunitx/.test(pre))
    .filter(([k, v]) => v && new RegExp(`\\\\${k}(?![a-zA-Z])`).test(body))
    .map(([k, v]) => `\\providecommand{\\${k}}{${v}}\n`)
    .join('');
  return (
    BASE +
    FEATURES.filter(([re]) => re.test(all))
      .map(([, t]) => t + '\n')
      .join('') +
    chinese(all) +
    symbols(all) +
    alg +
    (/\\label\{/.test(body) && many(doc)
      ? R`% Lettered headings past Z: AA, BB, ...
\makeatletter\let\p@Alph\@Alph\def\@Alph#1{\ifnum#1>26 \p@Alph{\numexpr#1-26\relax}\p@Alph{\numexpr#1-26\relax}\else\p@Alph{#1}\fi}\makeatother
`
      : '') +
    (book
      ? BOOK_PRELUDE + (alg.includes('{algorithm}') ? '\\numberwithin{algorithm}{chapter}\n' : '')
      : l.look === 'ieee'
        ? ''
        : `% ${l.look === 'tie' ? 'The look of IEEE Transactions on Industrial Electronics (IEEEtranTIE).' : 'The look of IEEE Transactions on Industrial Informatics.'}\n${SANS(l.look === 'tii')}\n`) +
    heads +
    (l.line !== 1 ? `\\renewcommand{\\baselinestretch}{${l.line}}\n` : '') +
    compat +
    (Object.keys(extra).length
      ? `% paper-editor: ${JSON.stringify(extra).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`
      : '') +
    shims(pre) +
    (pre ? `% --- custom preamble ---\n${pre}\n% --- end custom preamble ---\n` : '') +
    (l.floats === 'here' && FLOATS.test(body + pre) ? HERE + '\n' : '') +
    '% Fixed metadata, so equal sources give byte-identical PDFs.\n\\pdfinfoomitdate=1\n\\pdfsuppressptexinfo=-1\n\\pdftrailerid{}\n\\setcounter{topnumber}{4}\n\\setcounter{totalnumber}{6}\n\\setcounter{dbltopnumber}{3}\n'
  );
}
function many(doc: PMNode): boolean {
  let n = 0,
    hit = false;
  doc.forEach((x) => {
    if (x.type.name !== 'heading') return;
    if (x.attrs.level === 1) n = 0;
    else if (x.attrs.level === 2 && ++n > 26) hit = true;
  });
  return hit;
}
