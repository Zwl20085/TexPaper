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
ok('no page errors', !errors.length, errors); await browser.close(); s.close(); process.exit(failed ? 1 : 0);
