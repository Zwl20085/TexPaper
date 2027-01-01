import type { Assets } from '../files/assets';
import { parseLatex } from '../latex/parse';

const TEX = String.raw`\documentclass[journal]{IEEEtran}
\begin{document}
\title{A Sample Paper Showing What This Editor Does}
\author{First~A.~Author, \IEEEmembership{Member,~IEEE}, and Second~B.~Author\thanks{Manuscript received Month xx, 20xx. This sample text and its figures are placeholders. Replace them with your own.}\thanks{F. A. Author is with the Department of Electrical and Electronic Engineering, Example University (e-mail: author@example.edu).}}
\markboth{IEEE Transactions on Power Electronics, VOL. XX, NO. X, XXXX 2026}{AUTHOR et al.: A SAMPLE PAPER}
\begin{abstract}
This sample paper is a working document. Type anywhere, as in a word processor, and the page on the right is rebuilt by \LaTeX{} with the IEEEtran class. Numbers for sections, equations, figures, tables and references are kept up to date for you, and the same file exports to Word with editable equations.
\end{abstract}
\begin{IEEEkeywords}
Document preparation, equations, figures, tables, typesetting.
\end{IEEEkeywords}
\section{Introduction}\label{sec:intro}
This paragraph starts with the large first letter that IEEE journals use. It appears by itself after the first heading. The IEEEtran class \cite{shell} is built on \LaTeX{} \cite{lamport}, which is built on \TeX{} \cite{knuth}. Citations are ordered by first use, so inserting an earlier one renumbers the rest.

Section~\ref{sec:model} shows equations, Section~\ref{sec:results} shows a figure and a table, and all cross-references follow when things move.
\section{Equations}\label{sec:model}
\subsection{A Converter Model}
The averaged inductor current $i_L$ and capacitor voltage $v_C$ of a buck converter satisfy
\begin{equation}\label{eq:state}
\begin{aligned}
L\frac{\mathrm{d}i_L}{\mathrm{d}t} &= dV_{\mathrm{in}} - v_C \\
C\frac{\mathrm{d}v_C}{\mathrm{d}t} &= i_L - \frac{v_C}{R}
\end{aligned}
\end{equation}
where $d$ is the duty ratio, $V_{\mathrm{in}}$ the input voltage and $R$ the load. In steady state \eqref{eq:state} gives $v_C = dV_{\mathrm{in}}$. The peak-to-peak ripple is
\begin{equation}\label{eq:ripple}
\Delta i_L = \frac{V_{\mathrm{in}}\,d\left(1-d\right)}{L f_{\mathrm{sw}}}.
\end{equation}

Double-click an equation to change it, or press Alt and = to start a new one inside a sentence.
\subsection{Lists}
Lists work as expected:
\begin{itemize}
\item drag a picture into the page to add a figure;
\item paste BibTeX to add references;
\item hold Ctrl and click a citation to jump to it.
\end{itemize}
\section{Figures and Tables}\label{sec:results}
Fig.~\ref{fig:wave} is drawn from \eqref{eq:ripple} with the values in Table~\ref{tab:par}. Figures and tables stay where you put them; the Layout tab can move them to the top of a column, as IEEE prints them.
\begin{figure}[!t]
\centering
\includegraphics[width=1\linewidth]{sample-ripple.png}
\caption{Calculated inductor-current ripple against duty ratio for three switching frequencies.}
\label{fig:wave}
\end{figure}
\begin{table}[!t]
\caption{Values Used in the Example}
\label{tab:par}
\centering
\begin{tabular}{lcc}
\toprule
\textbf{Quantity} & \textbf{Symbol} & \textbf{Value} \\
\midrule
Input voltage & $V_{\mathrm{in}}$ & 48 V \\
Inductance & $L$ & 22 µH \\
Switching frequency & $f_{\mathrm{sw}}$ & 100, 200, 400 kHz \\
\bottomrule
\end{tabular}
\end{table}
\section{Conclusion}
Use File, New to start from an empty paper.
\begin{thebibliography}{9}
\bibitem{shell} M. Shell, ''How to use the IEEEtran LaTeX class,'' \emph{CTAN}, 2015.
\bibitem{lamport} L. Lamport, \emph{LaTeX: A Document Preparation System}, 2nd ed. Reading, MA, USA: Addison-Wesley, 1994.
\bibitem{knuth} D. E. Knuth, \emph{The TeXbook}. Reading, MA, USA: Addison-Wesley, 1984.
\end{thebibliography}
\end{document}`.replace("''How", '``How');

export async function sampleDoc(assets: Assets) {
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 840;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1400, 840);
  const X = (d: number) => 170 + d * 1160,
    Y = (a: number) => 690 - a * 100;
  g.font = '40px Arial, sans-serif';
  g.lineWidth = 2;
  g.textAlign = 'center';
  for (let i = 0; i <= 5; i++) {
    g.strokeStyle = '#ddd';
    g.beginPath();
    g.moveTo(X(i / 5), Y(0));
    g.lineTo(X(i / 5), Y(6));
    g.stroke();
    g.fillStyle = '#222';
    g.fillText((i / 5).toFixed(1), X(i / 5), 745);
  }
  for (let a = 0; a <= 6; a++) {
    g.strokeStyle = '#ddd';
    g.beginPath();
    g.moveTo(X(0), Y(a));
    g.lineTo(X(1), Y(a));
    g.stroke();
    g.fillStyle = '#222';
    g.textAlign = 'right';
    g.fillText(String(a), 150, Y(a) + 14);
    g.textAlign = 'center';
  }
  const cols = ['#0b57a4', '#c0392b', '#2e7d32'],
    dash = [[], [22, 12], [6, 10]];
  [100e3, 200e3, 400e3].forEach((f, k) => {
    g.strokeStyle = cols[k];
    g.lineWidth = 6;
    g.setLineDash(dash[k]);
    g.beginPath();
    for (let i = 0; i <= 200; i++) {
      const d = i / 200,
        a = (48 * d * (1 - d)) / (22e-6 * f);
      if (i) g.lineTo(X(d), Y(a));
      else g.moveTo(X(d), Y(a));
    }
    g.stroke();
    g.fillStyle = cols[k];
    g.textAlign = 'center';
    g.fillText(`${f / 1e3} kHz`, X(0.5), Y((48 * 0.25) / (22e-6 * f)) - 18);
  });
  g.setLineDash([]);
  g.strokeStyle = '#222';
  g.lineWidth = 3;
  g.strokeRect(X(0), Y(6), 1160, 600);
  g.fillStyle = '#222';
  g.fillText('Duty ratio d', X(0.5), 810);
  g.save();
  g.translate(60, Y(3));
  g.rotate(-Math.PI / 2);
  g.fillText('Ripple current (A)', 0, 0);
  g.restore();
  const b = await new Promise<Blob>((ok) => c.toBlob((x) => ok(x!), 'image/png'));
  await assets.add(b, 'sample-ripple.png', true);
  return parseLatex(TEX);
}
