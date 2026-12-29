// A made-up book on electrical machines, with what an author of one puts in it. machineBook() gives the bytes of a zip.
import JSZip from 'jszip';
import { deflateSync, crc32 } from 'node:zlib';
/** A plain drawing as a PNG: a few sine waves in a frame. */
function png(w, h, waves) {
  const row = w * 3 + 1,
    d = Buffer.alloc(row * h, 255);
  for (let y = 0; y < h; y++) d[y * row] = 0;
  const dot = (x, y, c) => {
    if (x >= 0 && y >= 0 && x < w && y < h) c.forEach((v, i) => (d[y * row + 1 + x * 3 + i] = v));
  };
  for (let x = 0; x < w; x++) for (const y of [0, 1, h >> 1, h - 2, h - 1]) dot(x, y, [90, 90, 90]);
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) dot(x, y, [90, 90, 90]);
  const C = [
    [31, 95, 168],
    [200, 60, 40],
    [40, 140, 70],
  ];
  for (let k = 0; k < waves; k++)
    for (let x = 0; x < w * 4; x++)
      for (let t = -2; t < 3; t++)
        dot(x >> 2, Math.round(h / 2 - h * 0.4 * Math.sin((x / w / 4) * 12.566 - k * 2.094)) + t, C[k % 3]);
  const chunk = (t, b) => {
    const o = Buffer.alloc(b.length + 12);
    o.writeUInt32BE(b.length);
    o.write(t, 4);
    b.copy(o, 8);
    o.writeUInt32BE(crc32(o.subarray(4, b.length + 8)) >>> 0, b.length + 8);
    return o;
  };
  const H = Buffer.alloc(13);
  H.writeUInt32BE(w);
  H.writeUInt32BE(h, 4);
  H[8] = 8;
  H[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', H),
    chunk('IDAT', deflateSync(d)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const R = String.raw;
const say = [
  'The air-gap field of the machine is set by the stator currents and by the magnets on the rotor.',
  'At light load the iron loss is larger than the copper loss, so the efficiency depends on the flux level.',
  'The end windings add leakage inductance and copper loss but no torque.',
  'A skew of one slot pitch lowers the cogging torque at the price of a slightly smaller back EMF.',
  'The winding temperature limits the continuous torque, while the inverter limits the peak torque.',
  'In the $dq$ frame the steady-state currents are constant, which makes the controller simple.',
  'Saturation of the teeth lowers $L_q$ first, because the $q$-axis flux crosses the bridges.',
];
const text = (n, s = 0) => Array.from({ length: n }, (_, i) => say[(i * 3 + s) % say.length]).join(' ');
export const TEX = R`\documentclass{book}
\begin{document}
\title{Permanent-Magnet Machines and Their Drives}\author{Alex Example, \IEEEmembership{Senior Member, IEEE}, and Sam Sample\thanks{A. Example is with the Example Institute.}}
\maketitle
\begin{abstract}
Design, modelling and control of permanent-magnet machines.
\end{abstract}
\begin{IEEEkeywords}
Electric machines, permanent magnets, torque control.
\end{IEEEkeywords}
\chapter*{Preface}
This book grew out of lecture notes. ${text(6)}

${text(5, 2)}
\chapter*{Nomenclature}
\begin{itemize}
\item $R_s$: stator resistance, \textohm{}
\item $\psi_m$: flux linkage of the magnets, Wb
\item $\omega_e$: electrical angular speed, rad/s
\end{itemize}
\part{Fundamentals}\label{part:f}
\chapter{Magnetic Circuits}\label{ch:mag}
Every machine starts from a magnetic circuit\index{magnetic circuit}\label{ix:1} \cite{pyrhonen,hendershot}. ${text(5)} The control of the machine follows in Chapter~\ref{ch:ctl}, and the proofs are in Appendix~\ref{ap:dq}.
\section{Reluctance and Flux}\label{sec:rel}
\subsection{Amp\`ere's Law}\label{sec:amp}
${text(6, 1)}
\begin{equation}
\oint_C \mathbf{H}\cdot d\mathbf{l} = N i, \qquad \Phi = \frac{N i}{\mathcal{R}_g + \mathcal{R}_m}
\label{eq:amp}
\end{equation}
where $\mathcal{R}_g = g/(\mu_0 A)$ is the reluctance\index{reluctance}\label{ix:2} of the air gap.\footnote{Fringing is neglected here; see $\mathcal{R}_m$ in Section~\ref{sec:mat}.}
\subsubsection{Fringing} ${text(3, 4)}
\begin{figure}[t]
\centering
\includegraphics[width=0.8\linewidth]{figures/bemf.png}
\caption{Back electromotive force $e_{abc}$ of the three phases at 1500~r/min.}
\label{fig:bemf}
\end{figure}

${text(8, 3)} Figure~\ref{fig:bemf} shows the result.

${text(7, 5)}
\section{Magnet Materials}\label{sec:mat}
Table~\ref{tab:mat} lists common magnets\index{permanent magnet!materials}\label{ix:3} \cite{hendershot}. ${text(4, 2)}
\begin{table}[t]
\caption{Typical Properties of Permanent Magnets at 20~\textdegree C}
\label{tab:mat}
\centering
\begin{tabular}{lccc}
\toprule
Material & $B_r$ (T) & $H_c$ (kA/m) & $(BH)_{\max}$ (kJ/m$^3$)\\
\midrule
Ferrite & 0.41 & 290 & 32\\
SmCo & 1.10 & 820 & 230\\
NdFeB & 1.28 & 980 & 318\\
\bottomrule
\end{tabular}
\end{table}

${text(9, 1)}
\chapter{Mathematical Model of the Permanent-Magnet Synchronous Machine}\label{ch:model}
${text(4, 3)} The model uses the Park transformation\index{Park transformation}\label{ix:4} \cite{park,krause,pyrhonen,vas}.
\section{Voltage Equations}\label{sec:volt}
\begin{equation}
\begin{bmatrix} v_d\\ v_q \end{bmatrix} = \begin{bmatrix} R_s + pL_d & -\omega_e L_q\\ \omega_e L_d & R_s + pL_q \end{bmatrix} \begin{bmatrix} i_d\\ i_q \end{bmatrix} + \begin{bmatrix} 0\\ \omega_e \psi_m \end{bmatrix}
\label{eq:volt}
\end{equation}
\begin{equation}
\begin{aligned}
T_e &= \tfrac{3}{2} p \left( \psi_d i_q - \psi_q i_d \right)\\
&= \tfrac{3}{2} p \left[ \psi_m i_q + (L_d - L_q) i_d i_q \right]
\end{aligned}
\label{eq:torque}
\end{equation}
From \eqref{eq:volt} and \eqref{eq:torque}, ${text(6, 2)} Compare \eqref{eq:amp} in Section~\ref{sec:rel}.
\begin{figure}[t]
\centering
\subfloat[Phase currents]{\includegraphics[width=0.48\linewidth]{figures/bemf.png}}\hfil
\subfloat[Torque]{\includegraphics[width=0.48\linewidth]{figures/torque.png}}
\caption{Measured response to a step in the torque reference.}
\label{fig:step}
\end{figure}

${text(10, 4)}

${text(9, 6)}
\section{Losses}\label{sec:loss}
The losses\index{losses!iron}\label{ix:5}\index{losses!copper}\label{ix:6} have three parts:
\begin{enumerate}
\item copper loss, $P_{Cu} = 3 R_s I^2$;
\item iron loss, in the teeth and in the yoke;
\item mechanical loss.
\end{enumerate}
\begin{table}[t]
\caption{Losses at Rated Load}
\label{tab:loss}
\centering
\begin{tabular}{lcc}
\toprule
 & \multicolumn{2}{c}{Loss (W)}\\
\cmidrule(lr){2-3}
Part & Calculated & Measured\\
\midrule
Copper & 212.4 & 219.8\\
Iron & 96.1 & 104.5\\
Mechanical & 31.0 & 29.7\\
\bottomrule
\end{tabular}
\end{table}
${text(8, 5)}
\part{Control}\label{part:c}
\chapter{Field-Oriented Control}\label{ch:ctl}
Field-oriented control\index{control!field-oriented}\label{ix:7} \cite{vas,park} keeps $i_d$ and $i_q$ apart. As shown in Figure~\ref{fig:step} and Table~\ref{tab:loss} of Chapter~\ref{ch:model}, ${text(6, 1)}
\section{Current Controller}\label{sec:cc}
\begin{algorithm}[t]
\caption{Current Control in One Switching Period}
\label{alg:foc}
\begin{algorithmic}[1]
\STATE Sample $i_a$, $i_b$ and $\theta_e$
\IF{$|i| > I_{\max}$}
\STATE Stop the inverter
\ENDIF
\STATE $v_d \gets PI(i_d^* - i_d) - \omega_e L_q i_q$
\end{algorithmic}
\end{algorithm}
Algorithm~\ref{alg:foc} runs at 10~kHz. ${text(9, 2)}
\begin{equation}
L \frac{d^2 \theta}{dt^2} + \sum_{k=1}^{\infty} \frac{(-1)^k}{k^2} \sin(k \omega t) = \lim_{x \to 0} \frac{\sin x}{x}
\label{eq:long}
\end{equation}

${text(12, 3)}
\appendix
\chapter{Derivation of the $dq$ Model}\label{ap:dq}
\section{Transformation Matrix}\label{sec:tm}
${text(4)}
\begin{equation}
\mathbf{T}(\theta) = \frac{2}{3} \begin{bmatrix} \cos\theta & \cos(\theta - 2\pi/3)\\ -\sin\theta & -\sin(\theta - 2\pi/3) \end{bmatrix}
\label{eq:tm}
\end{equation}
Matrix \eqref{eq:tm} gives \eqref{eq:volt} \cite{krause}. See Section~\ref{sec:tm} and Table~\ref{tab:units}.
\begin{table}[t]
\caption{Units}
\label{tab:units}
\centering
\begin{tabular}{lc}
\toprule
Quantity & Unit\\
\midrule
Flux & Wb\\
\bottomrule
\end{tabular}
\end{table}
\begin{thebibliography}{9}
\bibitem{pyrhonen} J.~Writer, \emph{Design of Rotating Machines}, 2nd~ed. Hoboken, NJ, USA: Wiley, 2014.
\bibitem{hendershot} B.~Writer and C.~Writer, \emph{Design of Magnet Machines}. New York, NY, USA: Example, 2010.
\bibitem{park} D.~Writer, “Two-reaction theory,” \emph{Trans. Example}, vol.~48, no.~3, pp.~716--727, Jul. 1929.
\bibitem{krause} E.~Writer, \emph{Analysis of Machinery}, 3rd~ed. Hoboken, NJ, USA: Wiley, 2013.
\bibitem{vas} F.~Writer, \emph{Torque Control}. Oxford, U.K.: Example, 1998.
\end{thebibliography}
\begin{IEEEbiographynophoto}{Alex Example}
works on machines and drives.
\end{IEEEbiographynophoto}
\begin{IEEEbiographynophoto}{Sam Sample}
works on power electronics.
\end{IEEEbiographynophoto}
\end{document}
`;
export const wave = png;
export async function machineBook() {
  const z = new JSZip();
  z.file('main.tex', TEX);
  z.file('figures/bemf.png', png(900, 420, 3));
  z.file('figures/torque.png', png(900, 420, 1));
  return z.generateAsync({ type: 'base64' });
}
