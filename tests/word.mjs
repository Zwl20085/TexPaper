// What the Word file must hold for things that looked wrong in real Word. node tests/word.mjs. Run `npm run build` first.
import fs from 'node:fs'; import JSZip from 'jszip';
import { serve, launch } from './e2e.mjs';
const s = serve(); const { browser, page, errors } = await launch(s.url); let failed = 0;
const ok = (n, v, x = '') => { if (!v) failed++; console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x).slice(0, 600)}`}`); };
await page.evaluate((t) => __app.open(new File([t], 'word.tex')), fs.readFileSync(new URL('./fixture/word.tex', import.meta.url), 'utf8')); await page.waitForTimeout(400);
const b64 = await page.evaluate(async () => { const r = await __app.docx(); let o = ''; for (const c of r.blob) o += String.fromCharCode(c); return btoa(o); });
const z = await JSZip.loadAsync(Buffer.from(b64, 'base64')), x = await z.file('word/document.xml').async('string'), st = await z.file('word/styles.xml').async('string'), rel = await z.file('word/_rels/document.xml.rels').async('string');
const d = [...x.matchAll(/<m:begChr m:val="([^"]*)"\/>(?:<m:sepChr m:val="([^"]*)"\/>)?<m:endChr m:val="([^"]*)"\/>/g)].map((m) => m.slice(1).join(','));
ok('cases brace, evaluation bar and set braces grow', d.includes('{,,') && d.includes(',,|') && d.includes('{,|,}'), d);
ok('no empty matrix cell', !/<m:e><\/m:e>|<m:e\/>/.test(x)); ok('relation at the start of a cell has a left side', /\u200b<\/m:t><\/m:r><m:r>(?:(?!<m:t).)*<m:t xml:space="preserve">=/.test(x));
const pic = x.match(/descr="\\begin\{algorithm\}[^>]*>/), ids = [...x.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
ok('algorithm is a picture with its source as description', !!pic && ids.length > 0 && ids.every((i) => rel.includes(`Id="${i}"`)), ids);
const style = (n) => st.match(new RegExp(`<w:style [^>]*w:styleId="${n}".*?</w:style>`))?.[0] ?? '';
ok('title and headings are not hyphenated', ['Title', 'Authors', 'Heading1', 'Heading2'].every((n) => /suppressAutoHyphens/.test(style(n))));
ok('run-in headings are justified', ['Heading3', 'Heading4'].every((n) => /<w:jc w:val="both"\/>/.test(style(n))), style('Heading3'));
// Wide floats: never on page 1, numbers right although they moved.
const word = async (t) => { await page.evaluate((t) => __app.open(new File([t], 'w.tex')), t); await page.waitForTimeout(500); const b = await page.evaluate(async () => { const r = await __app.docx(); let o = ''; for (const c of r.blob) o += String.fromCharCode(c); return [btoa(o), r.warnings]; }); const z = await JSZip.loadAsync(Buffer.from(b[0], 'base64')); return { x: await z.file('word/document.xml').async('string'), h: await z.file('word/header_even.xml').async('string'), w: b[1] }; };
const T = (id, s = '') => `\\begin{table${s}}[t]\n\\caption{${id}}\n\\label{${id}}\n\\begin{tabular}{cc}\na & b \\\\\n1 & 2 \\\\\n\\end{tabular}\n\\end{table${s}}\n`, para = (n) => Array.from({ length: n }, (_, i) => `Paragraph ${i} ${'has some words to fill the page with '.repeat(9)}.`).join('\n\n') + '\n\n', D = (b) => `\\documentclass[journal]{IEEEtran}\n\\begin{document}\n\\title{T}\n\\author{A}\n\\maketitle\n\\section{One}\n${b}\\end{document}`;
let r = await word(D(para(3) + T('WIDE', '*') + para(3) + T('SLIM') + para(30))); const pw = r.x.indexOf('WIDE</w:t>'), ps = r.x.indexOf('SLIM</w:t>'), seqs = [...r.x.matchAll(/SEQ Table [^<]*/g)].map((m) => m[0].trim());
ok('a wide table waits for page 2, its number stays', ps > 0 && pw > ps && (r.x.slice(0, pw).match(/Paragraph \d+/g) ?? []).length > 12 && /\\r 2$/.test(seqs[0]) && /\\r 1$/.test(seqs[1]), [pw, ps, seqs]);
r = await word(D('Short.\n\n' + T('WIDE', '*'))); ok('in a one-page paper it goes below the text', r.x.indexOf('WIDE</w:t>') > r.x.indexOf('Short') && !/tblpPr/.test(r.x) && (r.x.match(/<w:sectPr>/g) ?? []).length === 3);
ok('one-sided paper: equal headers', !/<w:tab\/><\/w:r>.*IEEE/.test(r.h), r.h.slice(-500));
r = await word(D('Before.\n\n\\clearpage\n\nAfter.\n\n\\vspace{2mm}\n\nEnd.')); ok('page break in Word, space left out', /w:br w:type="page"/.test(r.x) && !/highlight/.test(r.x) && !r.w.length, r.w);
r = await word(D('Before.\n\n\\begin{algorithm*}\n\\caption{Wide one}\n\\begin{algorithmic}\n\\STATE one\n\\end{algorithmic}\n\\end{algorithm*}\n\nAfter.')); ok('wide block becomes a picture, packages load by themselves', /descr="\\begin\{algorithm\*/.test(r.x) && !r.w.length, r.w);
await page.waitForTimeout(1500); ok('and it builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
await page.evaluate((t) => __app.open(new File([t], 'w.tex')), D('Before.\n\nMiddle.')); await page.evaluate(() => { const v = __app.view, S = __app.schema; let p = 0; v.state.doc.forEach((n, o) => { if (n.textContent === 'Middle.') p = o; }); v.dispatch(v.state.tr.insert(p, S.nodes.raw_block.create({ latex: '\\begin{center} open' }))); }); await page.waitForTimeout(2500); ok('an unclosed environment is left out, the rest is built', /never closed.*Left out/.test(await page.textContent('.build')) && await page.evaluate(() => !!__app.build.pdf), await page.textContent('.build'));
ok('no page errors', !errors.length, errors); await browser.close(); s.close(); process.exit(failed ? 1 : 0);
