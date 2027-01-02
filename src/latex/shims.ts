/** Packages that the TeX in this app does not have. A paper that loads one still gives a PDF: theorems and units are set in a simple way, and every other package counts as loaded and does nothing. Where the real package is installed, LaTeX leaves these files alone. */
const R = String.raw;
const THEOREMS = R`\newcommand{\theoremstyle}[1]{\def\sh@style{#1}}\def\sh@style{plain}\newcommand{\newtheoremstyle}[9]{}
\newcommand{\qedsymbol}{\ensuremath{\square}}\newcommand{\qed}{\ifmmode\quad\else\hfill\fi\qedsymbol}\newcommand{\qedhere}{\qed\global\let\sh@qed\relax}\let\sh@qed\qed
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
\sh@U{kW}{kW}\sh@U{MW}{MW}\sh@U{mW}{mW}\sh@U{GW}{GW}\sh@U{W}{W}\sh@U{kV}{kV}\sh@U{mV}{mV}\sh@U{V}{V}\sh@U{kA}{kA}\sh@U{mA}{mA}\sh@U{uA}{\mu A}\sh@U{A}{A}\sh@U{Hz}{Hz}\sh@U{kHz}{kHz}\sh@U{MHz}{MHz}\sh@U{GHz}{GHz}\sh@U{mHz}{mHz}\sh@U{N}{N}\sh@U{kN}{kN}\sh@U{mN}{mN}\sh@U{MN}{MN}\sh@U{J}{J}\sh@U{kJ}{kJ}\sh@U{mJ}{mJ}\sh@U{MJ}{MJ}\sh@U{kWh}{kWh}\sh@U{Pa}{Pa}\sh@U{kPa}{kPa}\sh@U{MPa}{MPa}\sh@U{GPa}{GPa}\sh@U{m}{m}\sh@U{km}{km}\sh@U{dm}{dm}\sh@U{cm}{cm}\sh@U{mm}{mm}\sh@U{um}{\mu m}\sh@U{nm}{nm}\sh@U{s}{s}\sh@U{ms}{ms}\sh@U{us}{\mu s}\sh@U{ns}{ns}\sh@U{g}{g}\sh@U{kg}{kg}\sh@U{mg}{mg}\sh@U{K}{K}\sh@U{mK}{mK}\sh@U{F}{F}\sh@U{mF}{mF}\sh@U{uF}{\mu F}\sh@U{nF}{nF}\sh@U{pF}{pF}\sh@U{H}{H}\sh@U{mH}{mH}\sh@U{uH}{\mu H}\sh@U{kohm}{k\Omega}\sh@U{Mohm}{M\Omega}\sh@U{mohm}{m\Omega}\sh@U{dB}{dB}\sh@U{eV}{eV}\sh@U{keV}{keV}\sh@U{MeV}{MeV}\sh@U{mol}{mol}\sh@U{L}{L}\sh@U{l}{l}
\newcommand{\DeclareSIUnit}[3][]{\expandafter\sh@decl\string#2\sh@end{#3}}\def\sh@decl#1#2\sh@end#3{\sh@U{#2}{{\let\sh@sep\@empty#3}}}
\def\sh@per{\let\sh@sep\@empty/}\def\sh@sq{\ensuremath{^2}}\def\sh@cu{\ensuremath{^3}}
\def\sh@square#1{#1\sh@sq}\def\sh@cubic#1{#1\sh@cu}\def\sh@to#1{\ensuremath{^{#1}}}
\newcommand{\si}[2][]{{\let\sh@sep\@empty\sh@names\let\per\sh@per\let\squared\sh@sq\let\cubed\sh@cu\let\square\sh@square\let\cubic\sh@cubic\let\tothe\sh@to\ensuremath{\mathrm{#2}}}}
% Numbers as people type them: 1,5 and 2 x 10 and 1.2 +- 0.1 and 3E4.
\def\sh@rep#1#2{\def\sh@go##1#1##2\sh@end{\toks@\expandafter{\the\toks@##1}\if\relax\detokenize{##2}\relax\else\toks@\expandafter{\the\toks@#2}\sh@go##2\sh@end\fi}\toks@{}\expandafter\sh@go\sh@t#1\sh@end\edef\sh@t{\the\toks@}}
\def\sh@num#1{\ensuremath{\def\sh@t{#1}\sh@rep{+-}{\pm}\sh@rep{x}{\times}\sh@rep{,}{.}\sh@rep{E}{e}\expandafter\sh@exp\sh@t ee\sh@end}}
\def\sh@exp#1e#2e#3\sh@end{#1\if\relax\detokenize{#2}\relax\else\if\relax\detokenize{#1}\relax\else\times\fi10^{#2}\fi}
% Lists: 1, 2 and 3.
\def\sh@list#1{\sh@item#1;\sh@end}\def\sh@item#1;#2\sh@end{\sh@num{#1}\if\relax\detokenize{#2}\relax\else\sh@more#2\sh@end\fi}
\def\sh@more#1;#2\sh@end{\if\relax\detokenize{#2}\relax\ and \sh@num{#1}\else, \sh@num{#1}\sh@more#2\sh@end\fi}
\newcommand{\numlist}[2][]{\sh@list{#2}}\newcommand{\SIlist}[2][]{\sh@list{#2}\sh@SI}\let\qtylist\SIlist
\newcommand{\num}[2][]{\sh@num{#2}}
\newcommand{\SI}[2][]{\sh@num{#2}\sh@SI}\newcommand{\sh@SI}[2][]{\,\si{#2}}
\let\qty\SI\let\unit\si
\def\ang{\@ifnextchar[\sh@angle{\sh@angle[]}}\def\sh@angle[#1]#2{\ensuremath{\sh@dms#2;;;\sh@end}}
\def\sh@dms#1;#2;#3;#4\sh@end{#1\if\relax\detokenize{#1}\relax\else^\circ\fi\if\relax\detokenize{#2}\relax\else#2^{\prime}\fi\if\relax\detokenize{#3}\relax\else#3^{\prime\prime}\fi}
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
