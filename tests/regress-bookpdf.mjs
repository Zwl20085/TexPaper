// What a book prints: numbers, contents, bookmarks, packages that are missing here. node tests/regress-bookpdf.mjs. Run `npm run build` first. ONLY=BK36 runs single steps.
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { start, step, done, ev, W, build, tab, btn } from './regress-lib.mjs';
const { page } = await start();
const open = async (src) => {
    await ev((s) => __app.open(new File([s], 'made-up.tex')), src);
    await W(300);
  },
  whole = async () => {
    await build(null);
    await tab('Book');
    await btn('Build all pages');
    return build(/^(?!.*in this chapter).*built in/);
  },
  chapter = async (x) => {
    await ev((x) => {
      const v = __app.view;
      let at = 0;
      v.state.doc.forEach((n, p) => {
        if (n.type.name === 'heading' && n.attrs.level === 1 && n.textContent.includes(x)) at = p + 1;
      });
      v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near(v.state.doc.resolve(at))));
    }, x);
    await W(200);
    return build();
  },
  pdf = async () => {
    const b = await ev(() => {
      let s = '';
      for (const x of __app.build.pdf) s += String.fromCharCode(x);
      return btoa(s);
    });
    const d = await getDocument({ data: new Uint8Array(Buffer.from(b, 'base64')), verbosity: 0 }).promise,
      text = [];
    for (let i = 1; i <= d.numPages; i++)
      text.push(
        (await (await d.getPage(i)).getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join(''),
      );
    return { d, text };
  };
const BOOK = (body, pre = '') =>
  `\\documentclass{book}\n${pre}\n\\begin{document}\n\\title{Made-up Machines (Ü)}\n\\author{A. Author}\n\\maketitle\n${body}\n\\end{document}`;

await step('[BK36] sections of a chapter without a number have none, and a reference names them', async () => {
  await open(
    BOOK(String.raw`\chapter*{Preface}
\section{For Whom}\label{who}
Readers.
\chapter{Flux}
\section{Real}
See Section~\ref{who}.
\chapter*{Conclusion}
\section{Loose}
Text.`),
  );
  await whole();
  const { text } = await pdf(),
    all = text.join('\n');
  assert.ok(!/0\.1|1\.2|2\.1/.test(all), all.slice(0, 600));
  assert.match(all, /1\.1\s*Real/);
  assert.match(all, /See Section “For Whom”/);
  const shown = await ev(() =>
    [...document.querySelectorAll('.outline button, .xref')].map((x) => x.dataset.num ?? x.textContent),
  );
  assert.ok(!shown.some((x) => /0\.1|1\.2/.test(x)), JSON.stringify(shown));
  await chapter('Conclusion');
  assert.ok(!/\d\.\d/.test((await pdf()).text.join('\n')));
});
await step('[BK37] notes and citations of a title stay out of the contents and the running heads', async () => {
  await open(
    BOOK(String.raw`\part{Basics\footnote{About the part.}}
\chapter{Flux\footnote{About the title.} and Force \cite{a}}
Text.
\newpage
More.
\begin{thebibliography}{9}
\bibitem{a} Made-up work.
\end{thebibliography}`),
  );
  await whole();
  const { d, text } = await pdf(),
    toc = text.find((t) => /Contents/.test(t));
  assert.match(toc, /Flux and Force(?! ?\[)/);
  assert.ok(!/Flux1|Basics1/.test(toc), toc);
  const part = text.findIndex((t) => /Part I/.test(t) && /Basics/.test(t) && !/Contents/.test(t));
  assert.match(text[part], /About the part/);
  assert.match(text[part + 1], /Flux/);
  const marks = await d.getOutline();
  assert.deepEqual(
    [marks[0].title, marks[0].items[0].title.replace(/ +/g, ' ').trim()],
    ['Part I: Basics', '1 Flux and Force'],
  );
  await chapter('Basics');
  assert.match((await pdf()).text[0], /About the part/);
});
await step('[BK38] the PDF of a book has bookmarks, page labels and its title', async () => {
  await open(
    BOOK(String.raw`\chapter*{Preface}
Hello.
\chapter{One}
\section{First}
Text.
\chapter{Two}
Text.`),
  );
  await whole();
  const { d, text } = await pdf(),
    o = await d.getOutline();
  assert.deepEqual(
    o.map((x) => [x.title, x.items.map((y) => y.title)]),
    [
      ['Preface', []],
      ['1 One', ['1.1 First']],
      ['2 Two', []],
    ],
  );
  const at = await d.getPageIndex((await d.getDestination(o[1].dest))[0]),
    labels = await d.getPageLabels();
  assert.match(text[at], /One[^]*First/);
  assert.equal(at % 2, 0, 'page 1 is the front of a sheet');
  assert.equal(labels[at], '1');
  assert.equal(labels[0], 'i');
  assert.equal((await d.getMetadata()).info.Title, 'Made-up Machines (Ü)');
});
await step('[BK39] from chapter 10 on the numbers in the contents do not cover the titles', async () => {
  await open(
    BOOK(
      Array.from({ length: 10 }, (_, i) => `\\chapter{C${i}}\nText.\n`).join('') +
        Array.from({ length: 10 }, (_, i) => `\\section{Name${i}}\nText.\n`).join(''),
    ),
  );
  await whole();
  const { d } = await pdf();
  let gap = null;
  for (let i = 1; i < 5 && gap === null; i++) {
    const l = (await (await d.getPage(i)).getTextContent()).items,
      k = l.findIndex((x) => x.str.startsWith('10.10'));
    if (k >= 0) {
      const t = l.slice(k).find((x) => x.str.includes('Name9'));
      gap = t === l[k] ? 9 : t.transform[4] - l[k].transform[4] - l[k].width;
    }
  }
  assert.ok(gap > 2, `gap ${gap}`);
});
await step(
  '[BK40] a book that loads packages missing here still gives a PDF, with its theorems and units',
  async () => {
    await open(
      BOOK(
        String.raw`\chapter{One}
See Theorem~\ref{t1}. It carries \SI{5.2}{\kilo\volt}, \SI{3e4}{\newton\per\metre\squared} and \num{12}.
\begin{theorem}[Name]\label{t1}
All is well.
\end{theorem}
\begin{proof} Easy. \end{proof}
\begin{note} Mind this. \end{note}`,
        String.raw`\usepackage{amsthm,siunitx}
\usepackage[fast]{madeup}
\newtheorem{theorem}{Theorem}[chapter]
\theoremstyle{definition}
\newtheorem*{note}{Note}`,
      ),
    );
    const { status } = await chapter('One');
    assert.ok(!/problem|\?\?/.test(status), status);
    const t = (await pdf()).text.join('\n').replace(/\s+/g, ' ');
    for (const re of [
      /See Theorem 1\.1/,
      /5\.2 ?kV/,
      /3 ?× ?10 ?4 ?N\/m ?2/,
      /Theorem 1\.1 \(Name\)\./,
      /Proof\. Easy/,
      /Note\. Mind/,
    ])
      assert.match(t, re);
  },
);
await step(
  '[BK45] the Word file of a book has page numbers in its contents and index, and counts that hold',
  async () => {
    await open(
      BOOK(String.raw`\chapter{One}
Text with a converter\index{converter} and \cite{a}.
\section{First}
\begin{equation}a=b\label{e1}\end{equation}
More on the converter\index{converter}.
\chapter*{Interlude}
\begin{equation}c=d\label{e2}\end{equation}
See \eqref{e2}.
\chapter{Two}
\begin{equation}e=f\label{e3}\end{equation}
\begin{thebibliography}{9}
\bibitem{a} Made-up work.
\end{thebibliography}`),
    );
    const z = await JSZip.loadAsync(
        Buffer.from(
          await ev(async () => {
            const r = await __app.docx(),
              b = new Uint8Array(await new Blob([r.blob]).arrayBuffer());
            let s = '';
            for (const x of b) s += String.fromCharCode(x);
            return btoa(s);
          }),
          'base64',
        ),
      ),
      xml = await z.file('word/document.xml').async('string'),
      line = (style) =>
        [...xml.matchAll(/<w:p[ >](?:(?!<\/w:p>)[^])*<\/w:p>/g)]
          .map((m) => m[0])
          .filter((x) => x.includes(`w:val="${style}"`))
          .map((x) => [...x.matchAll(/<w:t(?: [^>]*)?>([^<]*)</g)].map((t) => t[1]).join(''));
    assert.deepEqual(line('TOC1'), ['1 One1', 'Interlude2', '2 Two3', 'Index4']);
    assert.deepEqual(line('TOC2'), ['1.1 First1', 'References1']);
    assert.deepEqual(line('Index1'), ['converter, 1']);
    assert.deepEqual(
      [...xml.matchAll(/SEQ Equation[^<]*/g)].map((m) => /\\s 1/.test(m[0])),
      [true, false, true],
    );
  },
);
await done();
