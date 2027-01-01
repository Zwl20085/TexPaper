/** Packages that the TeX in this app does not have. A paper that loads one still gives a PDF: theorems and units are set in a simple way, and every other package counts as loaded and does nothing. Where the real package is installed, LaTeX leaves these files alone. */
const R = String.raw;
const THEOREMS = R`\newcommand{\theoremstyle}[1]{\def\sh@style{#1}}\def\sh@style{plain}\newcommand{\newtheoremstyle}[9]{}
\newcommand{\qedsymbol}{$\square$}\newcommand{\qed}{\hfill\qedsymbol}\newcommand{\qedhere}{\qed\global\let\sh@qed\relax}\let\sh@qed\qed
\let\sh@thm\newtheorem\def\newtheorem{\@ifstar\sh@star\sh@plain}
\def\sh@plain#1{\expandafter\let\csname sh@st@#1\endcsname\sh@style\sh@thm{#1}}
\def\sh@star#1#2{\expandafter\let\csname sh@st@#1\endcsname\sh@style\newenvironment{#1}{\def\@currenvir@{#1}\@ifnextchar[{\sh@open{#1}{#2}}{\sh@begin{#1}{#2}}}{\endtrivlist}}
\def\sh@open#1#2[#3]{\sh@begin{#1}{#2\ (#3)}}
\def\sh@begin#1#2{\trivlist\item[\hskip\labelsep{\bfseries #2.}]\sh@font{#1}}
\def\sh@font#1{\expandafter\ifx\csname sh@st@#1\endcsname\sh@plainstyle\itshape\else\normalfont\fi}\def\sh@plainstyle{plain}
\def\@begintheorem#1#2{\trivlist\item[\hskip\labelsep{\bfseries #1\ #2.}]\sh@font{\@currenvir}}
\def\@opargbegintheorem#1#2#3{\trivlist\item[\hskip\labelsep{\bfseries #1\ #2\ (#3).}]\sh@font{\@currenvir}}
\newenvironment{proof}[1][Proof]{\par\global\let\sh@qed\qed\trivlist\item[\hskip\labelsep\itshape #1.]}{\sh@qed\endtrivlist}`;
const UNITS = R`\newcommand{\sisetup}[1]{}
\def\sh@u#1#2{\expandafter\def\csname su@#1\endcsname{\sh@sep#2\let\sh@sep\sh@dot}}
\def\sh@dot{\,}\let\sh@sep\@empty
\def\sh@p#1#2{\expandafter\def\csname su@#1\endcsname{\sh@sep#2\let\sh@sep\@empty}}
\def\sh@names{}
\def\sh@def#1#2#3{#1{#2}{#3}\g@addto@macro\sh@names{\expandafter\let\csname#2\expandafter\endcsname\csname su@#2\endcsname}}
\def\sh@U#1#2{\sh@def\sh@u{#1}{#2}}\def\sh@P#1#2{\sh@def\sh@p{#1}{#2}}
\sh@U{metre}{m}\sh@U{meter}{m}\sh@U{gram}{g}\sh@U{kilogram}{kg}\sh@U{second}{s}\sh@U{ampere}{A}\sh@U{kelvin}{K}\sh@U{mole}{mol}\sh@U{candela}{cd}
\sh@U{volt}{V}\sh@U{watt}{W}\sh@U{ohm}{\ensuremath{\Omega}}\sh@U{hertz}{Hz}\sh@U{farad}{F}\sh@U{henry}{H}\sh@U{tesla}{T}\sh@U{weber}{Wb}\sh@U{newton}{N}\sh@U{joule}{J}\sh@U{pascal}{Pa}\sh@U{coulomb}{C}\sh@U{siemens}{S}
\sh@U{radian}{rad}\sh@U{degree}{\ensuremath{^\circ}}\sh@U{celsius}{\ensuremath{^\circ}C}\sh@U{degreeCelsius}{\ensuremath{^\circ}C}\sh@U{percent}{\%}\sh@U{minute}{min}\sh@U{hour}{h}\sh@U{day}{d}\sh@U{litre}{L}\sh@U{liter}{L}\sh@U{bar}{bar}\sh@U{decibel}{dB}\sh@U{electronvolt}{eV}\sh@U{revolution}{r}\sh@U{rpm}{rpm}
\sh@P{pico}{p}\sh@P{nano}{n}\sh@P{micro}{\ensuremath{\mu}}\sh@P{milli}{m}\sh@P{centi}{c}\sh@P{deci}{d}\sh@P{kilo}{k}\sh@P{mega}{M}\sh@P{giga}{G}\sh@P{tera}{T}
\def\sh@per{\let\sh@sep\@empty/}\def\sh@sq{\ensuremath{^2}}\def\sh@cu{\ensuremath{^3}}
\def\sh@square#1{#1\sh@sq}\def\sh@cubic#1{#1\sh@cu}\def\sh@to#1{\ensuremath{^{#1}}}
\newcommand{\si}[2][]{{\let\sh@sep\@empty\sh@names\let\per\sh@per\let\squared\sh@sq\let\cubed\sh@cu\let\square\sh@square\let\cubic\sh@cubic\let\tothe\sh@to\ifmmode\mathrm{#2}\else\textup{#2}\fi}}
\def\sh@num#1{\ensuremath{\sh@exp#1ee\sh@end}}
\def\sh@exp#1e#2e#3\sh@end{#1\if\relax\detokenize{#2}\relax\else\times10^{#2}\fi}
\newcommand{\num}[2][]{\sh@num{#2}}
\newcommand{\SI}[2][]{\sh@num{#2}\sh@SI}\newcommand{\sh@SI}[2][]{\,\si{#2}}
\let\qty\SI\let\unit\si
\newcommand{\ang}[2][]{\ensuremath{#2^\circ}}
\newcommand{\SIrange}[3][]{\sh@num{#2}--\sh@num{#3}\sh@SI}\let\qtyrange\SIrange
\newcommand{\numrange}[3][]{\sh@num{#2}--\sh@num{#3}}`;
const OWN: Record<string, string> = { amsthm: THEOREMS, siunitx: UNITS };

/** Written in front of the author's preamble. */
export function shims(pre: string): string {
  const names = new Set(
    [...pre.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\usepackage\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)].flatMap((m) =>
      m[1].split(',').map((x) => x.trim()),
    ),
  );
  return [...names]
    .filter((n) => /^[\w-]+$/.test(n))
    .map(
      (n) =>
        `% Used only where the package ${n} is missing.\n\\begin{filecontents}{${n}.sty}\n\\DeclareOption*{}\\ProcessOptions\\relax\n${OWN[n] ? OWN[n] + '\n' : ''}\\end{filecontents}\n`,
    )
    .join('');
}
