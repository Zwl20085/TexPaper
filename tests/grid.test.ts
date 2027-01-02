// Figures with several pictures: reading those of other people, and what is saved of our own.
import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { toLatex } from '../src/latex/export';
import { parseLatex } from '../src/latex/parse';
import { emptyGrid, fillCells, rowsOf, sizeCell } from '../src/model/figures';
import { blankDoc, type FigImage, schema } from '../src/model/schema';

const N = schema.nodes;
const read = (body: string, cls = 'article') =>
  parseLatex(`\\documentclass{${cls}}\\begin{document}\n\\maketitle\n${body}\n\\end{document}`);
const figs = (d: PMNode) => d.children.filter((n) => n.type === N.figure);
const ims = (n: PMNode) => n.attrs.images as FigImage[];
const again = (f: PMNode) => {
  const d = blankDoc(),
    at = d.children.findIndex((n) => n.type === N.bibliography),
    k = [...d.children];
  k.splice(at, 0, f);
  return figs(
    parseLatex(
      toLatex(d.copy((d.content.constructor as never as { from(a: PMNode[]): PMNode['content'] }).from(k))).tex,
    ),
  )[0];
};

describe('figures of other people', () => {
  it('[SF1] subfigure environments keep the caption of the whole and of each picture', () => {
    const d = read(String.raw`See Fig.~\ref{fig:b}, \subref{fig:b} and Fig.~\ref{fig:all}.

\begin{figure}[t]
  \centering
  \begin{subfigure}[b]{0.3\textwidth}
    \includegraphics[width=\textwidth]{a.png}
    \caption{Drive $v_d$}\label{fig:a}
  \end{subfigure}
  \hfill
  \begin{subfigure}[b]{0.3\textwidth}
    \includegraphics[width=\textwidth]{b.png}
    \caption{Speed \cite{x}}
    \label{fig:b}
  \end{subfigure}
  \\
  \begin{subfigure}[b]{0.3\textwidth}
    \includegraphics[width=\linewidth]{c.png}
    \caption{Rotor}
  \end{subfigure}
  \caption{High-speed drives \cite{x}.}
  \label{fig:all}
\end{figure}

\begin{thebibliography}{1}\bibitem{x} X.\end{thebibliography}`);
    const [f] = figs(d);
    expect(f.firstChild!.textContent).toBe('High-speed drives .');
    expect(f.firstChild!.childCount).toBe(3);
    expect(f.attrs.id).toBe('fig:all');
    expect(ims(f).map((i) => i.sub)).toEqual(['Drive $v_d$', 'Speed [1]', 'Rotor']);
    expect(rowsOf(ims(f))).toEqual([[0, 1], [2]]);
    const refs: unknown[] = [];
    d.descendants((n) => {
      if (n.type === N.crossref) refs.push([n.attrs.target, n.attrs.sub]);
    });
    expect(refs).toEqual([
      ['fig:all', 'b'],
      ['fig:all', ''],
    ]);
    expect(d.textContent).toContain('(b) and');
    expect(rowsOf(ims(again(f)))).toEqual([[0, 1], [2]]);
  });
  it('[SF1] minipages with \\subcaption, \\subcaptionbox and \\subfloat', () => {
    const [a, b, c] = figs(
      read(String.raw`\begin{figure}\begin{minipage}{.48\linewidth}\includegraphics[width=\linewidth]{a}\subcaption{One}\end{minipage}\hfil\begin{minipage}{.48\linewidth}\includegraphics{b}\subcaption{Two}\end{minipage}\caption{Main}\end{figure}
\begin{figure}\subcaptionbox{One\label{s1}}[.4\linewidth]{\includegraphics[width=\linewidth]{a}}\subcaptionbox{Two}{\includegraphics[width=.4\linewidth]{b}}\caption{Main 2}\end{figure}
\begin{figure}\subfloat[][One]{\includegraphics[width=.3\linewidth]{a}\label{s3}}\subfloat[Two {[x]}]{\includegraphics[width=.3\linewidth]{b}}\caption{Main 3}\end{figure}`),
    );
    expect([a, b, c].map((f) => f.textContent)).toEqual(['Main', 'Main 2', 'Main 3']);
    expect([a, b].map((f) => ims(f).map((i) => i.sub))).toEqual([
      ['One', 'Two'],
      ['One', 'Two'],
    ]);
    expect(ims(c).map((i) => i.sub)).toEqual(['One', 'Two [x]']);
    expect([a, b, c].map((f) => ims(f).map((i) => i.width))).toEqual([
      [0.48, 0.48],
      [0.4, 0.4],
      [0.3, 0.3],
    ]);
  });
  it('[SF1] two minipages with a \\caption each are two figures', () => {
    const f = figs(
      read(
        String.raw`\begin{figure}\begin{minipage}{.48\linewidth}\includegraphics[width=\linewidth]{a}\caption{One}\label{f1}\end{minipage}\hfil\begin{minipage}{.48\linewidth}\includegraphics[width=\linewidth]{b}\caption{Two}\label{f2}\end{minipage}\end{figure}`,
      ),
    );
    expect(f.map((x) => [x.attrs.id, x.textContent, ims(x)[0].width])).toEqual([
      ['f1', 'One', 0.48],
      ['f2', 'Two', 0.48],
    ]);
  });
  it('[SF9] subfigures written line by line stand side by side, and a blank line begins a row', () => {
    const part = (c: string) =>
      `  \\begin{subfigure}[b]{0.3\\textwidth}\n    \\centering\n    \\includegraphics[width=\\textwidth]{${c}}\n    \\caption{${c}}\n    \\label{fig:${c}}\n  \\end{subfigure}\n`;
    const all = (between: string) =>
      rowsOf(
        ims(
          figs(
            read(
              `\\begin{figure}\n\\centering\n${['a', 'b', 'c'].map(part).join(between)}  \\caption{All}\n\\end{figure}`,
            ),
          )[0],
        ),
      );
    expect(all('  \\hfill\n')).toEqual([[0, 1, 2]]);
    expect(all('\n')).toEqual([[0], [1], [2]]);
    const mini =
      all('').length &&
      read(
        String.raw`\begin{figure}\begin{minipage}{.3\linewidth}\includegraphics{a}
\subcaption{One}

\end{minipage}\begin{minipage}{.3\linewidth}

\includegraphics{b}\subcaption{Two}\par\end{minipage}\caption{All}\end{figure}`,
      );
    expect(rowsOf(ims(figs(mini as PMNode)[0]))).toEqual([[0, 1]]);
  });
  it('[SF12] a part that is no picture leaves an empty cell with its caption, and is told', () => {
    const told: string[] = [],
      d = parseLatex(
        String.raw`\documentclass{article}\begin{document}\maketitle
See \ref{two}.

\begin{figure}\subfloat[One]{\includegraphics{a}}\subfloat[Two]{\fbox{Box}\label{two}}\subfloat[Three]{\includegraphics{c}}\caption{All}\end{figure}
\end{document}`,
        { left: (x) => told.push(x) },
      ),
      [f] = figs(d);
    expect(ims(f).map((i) => [i.asset, i.sub])).toEqual([
      ['a', 'One'],
      ['', 'Two'],
      ['c', 'Three'],
    ]);
    expect(told).toEqual(['Figure “All”, part (b): \\fbox{Box}']);
    expect(toLatex(d).tex).toContain('(b)');
  });
  it('[SF13] an empty cell that went through an older version is an empty cell again', () => {
    const [f] = figs(
      read(
        String.raw`\begin{figure}\subfloat[One]{\includegraphics[width=0.48\linewidth]{figures/a.png}}\hfil\subfloat[Two]{\includegraphics[width=0.48\linewidth]{figures/.png}}\caption{All}\end{figure}`,
      ),
    );
    expect(ims(f).map((i) => i.asset)).toEqual(['a.png', '']);
    expect(f.attrs.cell).toBeGreaterThan(0);
  });
});
describe('our own', () => {
  it('a name in front of the caption stays', () => {
    const [f] = figs(read(String.raw`\begin{figure}\includegraphics{a}\label{fig:q}\caption{One}\end{figure}`));
    expect([f.attrs.id, f.textContent]).toEqual(['fig:q', 'One']);
  });
  it('[SF2] a grid comes back from the saved file as it was, with its empty cells', () => {
    const g = emptyGrid(2, 3),
      im = fillCells(
        ims(g),
        [
          { asset: 'a.png', width: 1, sub: '' },
          { asset: 'b.png', width: 1, sub: '', from: 'c.png' },
        ],
        1,
      ).map((x, i) => ({ ...x, sub: `Part ${i} $x^{2}$ [a] 5%` }));
    const f = g.type.create({ ...g.attrs, images: im, frame: true }, N.caption.create(null, schema.text('All')));
    expect(again(f).toJSON()).toEqual(f.toJSON());
  });
  it('a plain figure is written as before', () => {
    const f = N.figure.create(
      { id: 'fig:a', images: ['a', 'b', 'c'].map((a) => ({ asset: `${a}.png`, width: 0.48, sub: a })) },
      N.caption.create(null, schema.text('All')),
    );
    expect(again(f).toJSON()).toEqual(f.toJSON());
  });
  it('the corner of a cell moves its column, and never more than there is room', () => {
    const im = ims(emptyGrid(2, 3));
    expect(sizeCell(im, 4, 0.2).map((x) => x.width)).toEqual([0.32, 0.2, 0.32, 0.32, 0.2, 0.32]);
    expect(rowsOf(sizeCell(im, 4, 0.05))).toEqual(rowsOf(im));
    expect(sizeCell(im, 0, 0.9)[3].width).toBe(0.36);
  });
});
