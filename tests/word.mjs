// What the Word file must hold for things that looked wrong in real Word. node tests/word.mjs. Run `npm run build` first.
import fs from 'node:fs';
import JSZip from 'jszip';
import { serve, launch } from './e2e.mjs';
const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x).slice(0, 600)}`}`);
};
await page.evaluate(
  (t) => __app.open(new File([t], 'word.tex')),
  fs.readFileSync(new URL('./fixture/word.tex', import.meta.url), 'utf8'),
);
await page.waitForTimeout(400);
const b64 = await page.evaluate(async () => {
  const r = await __app.docx();
  let o = '';
  for (const c of r.blob) o += String.fromCharCode(c);
  return btoa(o);
});
const z = await JSZip.loadAsync(Buffer.from(b64, 'base64')),
  x = await z.file('word/document.xml').async('string'),
  st = await z.file('word/styles.xml').async('string'),
  rel = await z.file('word/_rels/document.xml.rels').async('string');
const d = [
  ...x.matchAll(/<m:begChr m:val="([^"]*)"\/>(?:<m:sepChr m:val="([^"]*)"\/>)?<m:endChr m:val="([^"]*)"\/>/g),
].map((m) => m.slice(1).join(','));
ok(
  'cases brace, evaluation bar and set braces grow',
  d.includes('{,,') && d.includes(',,|') && d.includes('{,,}') && d.includes('|,,') && !x.includes('m:sepChr'),
  d,
);
ok('no empty matrix cell', !/<m:e><\/m:e>|<m:e\/>/.test(x));
ok(
  'relation at the start of a cell has a left side',
  /\u200b<\/m:t><\/m:r><m:r>(?:(?!<m:t).)*<m:t xml:space="preserve">=/.test(x),
);
const pic = x.match(/descr="\\begin\{algorithm\}[^>]*>/),
  ids = [...x.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
ok(
  'algorithm is a picture with its source as description',
  !!pic && ids.length > 0 && ids.every((i) => rel.includes(`Id="${i}"`)),
  ids,
);
const style = (n) => st.match(new RegExp(`<w:style [^>]*w:styleId="${n}".*?</w:style>`))?.[0] ?? '';
ok(
  'title and headings are not hyphenated',
  ['Title', 'Authors', 'Heading1', 'Heading2'].every((n) => /suppressAutoHyphens/.test(style(n))),
);
ok(
  'run-in headings are justified',
  ['Heading3', 'Heading4'].every((n) => /<w:jc w:val="both"\/>/.test(style(n))),
  style('Heading3'),
);
// With figures at the top of a column, wide floats are never on page 1, and their numbers are right although they moved.
const word = async (t) => {
  await page.evaluate((t) => {
    void __app.open(new File([t], 'w.tex'));
  }, t);
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  const b = await page.evaluate(async () => {
    const r = await __app.docx();
    let o = '';
    for (const c of r.blob) o += String.fromCharCode(c);
    return [btoa(o), r.warnings];
  });
  const z = await JSZip.loadAsync(Buffer.from(b[0], 'base64'));
  return {
    x: await z.file('word/document.xml').async('string'),
    h: await z.file('word/header_even.xml').async('string'),
    w: b[1],
  };
};
const T = (id, s = '') =>
    `\\begin{table${s}}[t]\n\\caption{${id}}\n\\label{${id}}\n\\begin{tabular}{cc}\na & b \\\\\n1 & 2 \\\\\n\\end{tabular}\n\\end{table${s}}\n`,
  para = (n) =>
    Array.from({ length: n }, (_, i) => `Paragraph ${i} ${'has some words to fill the page with '.repeat(9)}.`).join(
      '\n\n',
    ) + '\n\n',
  D = (b) =>
    `\\documentclass[journal]{IEEEtran}\n% paper-editor: {"floats":"top"}\n\\begin{document}\n\\title{T}\n\\author{A}\n\\maketitle\n\\section{One}\n${b}\\end{document}`;
let r = await word(D(para(3) + T('WIDE', '*') + para(3) + T('SLIM') + para(30)));
const pw = r.x.indexOf('WIDE</w:t>'),
  ps = r.x.indexOf('SLIM</w:t>'),
  seqs = [...r.x.matchAll(/SEQ Table [^<]*/g)].map((m) => m[0].trim());
ok(
  'a wide table waits for page 2, its number stays',
  ps > 0 &&
    pw > ps &&
    (r.x.slice(0, pw).match(/Paragraph \d+/g) ?? []).length > 12 &&
    /\\r 2$/.test(seqs[0]) &&
    /\\r 1$/.test(seqs[1]),
  [pw, ps, seqs],
);
r = await word(D('Short.\n\n' + T('WIDE', '*')));
ok(
  'in a one-page paper it goes below the text',
  r.x.indexOf('WIDE</w:t>') > r.x.indexOf('Short') &&
    !/tblpPr/.test(r.x) &&
    (r.x.match(/<w:sectPr>/g) ?? []).length === 3,
);
ok('one-sided paper: equal headers', !/<w:tab\/><\/w:r>.*IEEE/.test(r.h), r.h.slice(-500));
r = await word(D('Before.\n\n\\clearpage\n\nAfter.\n\n\\vspace{2mm}\n\nEnd.'));
ok('page break in Word, space left out', /w:br w:type="page"/.test(r.x) && !/highlight/.test(r.x) && !r.w.length, r.w);
r = await word(
  D(
    'Before.\n\n\\begin{algorithm*}\n\\caption{Wide one}\n\\begin{algorithmic}\n\\STATE one\n\\end{algorithmic}\n\\end{algorithm*}\n\nAfter.',
  ),
);
ok(
  'wide block becomes a picture, packages load by themselves',
  /descr="\\begin\{algorithm\*/.test(r.x) && !r.w.length,
  r.w,
);
await page.waitForTimeout(1500);
ok('and it builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
await page.evaluate((t) => __app.open(new File([t], 'w.tex')), D('Before.\n\nMiddle.'));
await page.evaluate(() => {
  const v = __app.view,
    S = __app.schema;
  let p = 0;
  v.state.doc.forEach((n, o) => {
    if (n.textContent === 'Middle.') p = o;
  });
  v.dispatch(v.state.tr.insert(p, S.nodes.raw_block.create({ latex: '\\begin{center} open' })));
});
await page.waitForTimeout(2500);
ok(
  'an unclosed environment is left out, the rest is built',
  /never closed.*Left out/.test(await page.textContent('.build')) && (await page.evaluate(() => !!__app.build.pdf)),
  await page.textContent('.build'),
);
// Many wide floats: two for the same spot are at least a page of text apart; what is left stands after the text.
const F = (i) => T(`W${i}`, '*');
r = await word(D(para(30) + F(1) + F(2) + F(3) + F(4) + para(12) + F(5) + para(60)));
const at = [...r.x.matchAll(/w:tblpYSpec="(top|bottom)"/g)].map((m) => [m[1], m.index]);
const between = (a, b) => (r.x.slice(a, b).match(/Paragraph \d+/g) ?? []).length;
ok(
  'floats for one spot are a page apart',
  at.length === 5 && at.every(([k, i], n) => !at.slice(n + 1).some(([k2, i2]) => k2 === k && between(i, i2) < 14)),
  at.map(([k, i], n) => [k, n ? between(at[n - 1][1], i) : 0]),
);
r = await word(
  D(
    'One.\n\n\\begin{figure}[t]\n\\fbox{Raw box}\n\\caption{Raw}\n\\label{fig:raw}\n\\end{figure}\n\nSee Fig.~\\ref{fig:raw}.\n\n' +
      '\\begin{figure}[t]\n\\includegraphics{x.png}\n\\caption{Second}\n\\label{fig:b}\n\\end{figure}\n\nSee Fig.~\\ref{fig:b}.\n',
  ),
);
await page.keyboard.press('Escape');
const see = [...r.x.matchAll(/See (?:(?!<\/w:p>).)*?Fig\.[^<]*?(\d)/g)].map((m) => m[1]);
const tx = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);
ok(
  'a figure in LaTeX code keeps its content and counts',
  /Raw box/.test(tx) && !/lostref/.test(tx) && see.join() === '1,2' && /SEQ Figure[^<]*\\r 2/.test(r.x),
  [see, r.x.match(/SEQ Figure[^<]*/g)],
);
// Equations typed as code are numbered with the others.
await page.click('.tab:has-text("Insert")');
await page.click('button[aria-label="LaTeX code"]');
await page.fill('dialog textarea', '\\begin{align}\na&=b\\\\\nc&=d \\label{eq:q}\n\\end{align}');
await page.click('dialog .primary');
await page.waitForTimeout(200);
ok(
  'equation typed as code is an equation',
  await page.evaluate(() => {
    let y = false;
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'equation' && n.attrs.id === 'eq:q') y = true;
    });
    return y;
  }),
);
// A block is typeset alone, yet knows the numbers outside.
await word(
  D(
    'One.\n\n' +
      T('t1') +
      '\\begin{algorithm}\n\\caption{A}\n\\begin{algorithmic}\n\\STATE from Table~\\ref{t1}, \\cite{k}\n\\end{algorithmic}\n\\end{algorithm}\n\n\\begin{thebibliography}{1}\n\\bibitem{k} Key.\n\\end{thebibliography}\n',
  ),
);
ok(
  'no unknown references inside a block picture',
  await page.evaluate(() => {
    const l = __app.rawLog;
    return !!l.length && l.every((x) => !/undefined/.test(x));
  }),
  await page.evaluate(() => __app.rawLog),
);
await page.evaluate((t) => {
  void __app.open(new File([t], 'w.tex'));
}, D('One.\n\n\\begin{algorithm}\n\\caption{A}\n\\begin{algorithmic}\n\\STATE from \\ref{nowhere}\n\\end{algorithmic}\n\\end{algorithm}\n\n'));
await page.waitForTimeout(2500);
ok(
  'a reference to nowhere is reported',
  /not in the paper.*nowhere/.test(await page.textContent('.build')),
  await page.textContent('.build'),
);
// Greek with scripts, and Ctrl+Z after an automatic change.
await page.evaluate((t) => __app.open(new File([t], 'w.tex')), D('Start.'));
await page.evaluate(() => {
  const v = __app.view;
  let p = 0;
  v.state.doc.descendants((n, q) => {
    if (n.isText && n.text === 'Start.') p = q + 6;
  });
  const S = Object.getPrototypeOf(v.state.selection.constructor);
  v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(p))));
  v.focus();
});
const line = () =>
  page.evaluate(() => {
    let o = '';
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'paragraph' && n.textContent.startsWith('Start')) o = n.toString();
    });
    return o;
  });
await page.keyboard.type(' Uses \\theta_1^2\\alpha\\beta, and more');
ok(
  'Greek with several scripts',
  (await line()) === 'paragraph("Start. Uses θ", sub("1"), sup("2"), "αβ, and more")',
  await line(),
);
await page.keyboard.type(' text \\gamma ');
await page.keyboard.press('Control+z');
ok('Ctrl+Z takes back the automatic change only', /and more text \\\\gamma ?"\)$/.test(await line()), await line());
const bad = errors.filter((e) => !/Compilation failed/.test(e));
ok('no page errors', !bad.length, bad);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
