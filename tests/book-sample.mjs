const para =
  'The converter keeps the output voltage constant while the load changes, and the controller sets the duty cycle in each switching period. '.repeat(
    6,
  );
/** A small book with one of everything. */
export const BOOK = String.raw`\documentclass{book}
\begin{document}
\title{Power Converters for Electric Drives}\author{First Author, \IEEEmembership{Member, IEEE}\thanks{First Author is with a university.}}
\maketitle
\begin{abstract}
What the book is about.
\end{abstract}
\chapter*{Preface}
${para}
\part{Basics}\label{p1}
\chapter{Introduction to a Rather Long Chapter Title That Wraps}\label{c1}
A converter\index{converter}\label{ix:1} is shown in Figure~\ref{f1} and \cite{b,a}, with a note.\footnote{The first note.} ${para}
\begin{figure}[t]
\centering
\fbox{A drawing}
\caption{A figure made in LaTeX.}
\label{f1}
\end{figure}
\begin{equation}
v_o = D v_i
\label{e1}
\end{equation}
\section{History}\label{s11}
See Chapter~\ref{c2} and Section~\ref{s211}, Table~\ref{t1} and Appendix~\ref{ap}.\index{converter!history}\label{ix:2} ${para}

${para}

${para}

${para}
\begin{table}[t]
\caption{Ratings}
\label{t1}
\centering
\begin{tabular}{lcc}
\toprule
Part & Voltage & Current\\
\midrule
A & 400 & 10\\
\bottomrule
\end{tabular}
\end{table}
\begin{thebibliography}{9}
\bibitem{b} B.~Author, \emph{Book B}. New York, NY, USA: Wiley, 2020.
\bibitem{a} A.~Author, \emph{Book A}. Hoboken, NJ, USA: Wiley, 2021.
\end{thebibliography}
\chapter{Control}\label{c2}
${para}\footnote{A note in the second chapter.}
\section{Loops}\label{s21}
\subsection{Current Loop}\label{s211}
Only \cite{a} is used, with \eqref{e2}.\index{current loop}\label{ix:3}\index{converter}\label{ix:4}
\begin{equation}
c=d
\label{e2}
\end{equation}
\appendix
\chapter{Proofs}\label{ap}
\section{First Proof}\label{sa1}
Text with $x$ and \eqref{e3}.
\begin{equation}
x=y
\label{e3}
\end{equation}
\end{document}`;
