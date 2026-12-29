// Fires real paste events with clipboard contents like Office's: node tests/paste.mjs. Run `npm run build` first.
import { serve, launch, built } from './e2e.mjs';
const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${typeof x === 'string' ? x : JSON.stringify(x)}`}`);
};
const paste = async (data, o = {}) =>
  page.evaluate(
    async ([data, o]) => {
      const v = __app.view,
        S = __app.schema,
        N = S.nodes;
      if (!o.keep) {
        const d = v.state.doc;
        let b = 0;
        d.forEach((n, p) => {
          if (n.type.name === 'bibliography') b = p;
        });
        let a = 0;
        d.forEach((n, p, i) => {
          if (i === 5) a = p;
        });
        v.dispatch(
          v.state.tr.replaceWith(a, b, [
            N.heading.create({ id: 'sec:x' }, S.text('Intro')),
            o.node ? N[o.node].createAndFill() : N.paragraph.create(),
          ]),
        );
      }
      const Sel = Object.getPrototypeOf(v.state.selection.constructor);
      const d = v.state.doc;
      let at = -1;
      d.forEach((n, p, i) => {
        if (at < 0 && n.type.name === 'bibliography') at = p - 1;
      });
      if (o.at) {
        at = -1;
        d.descendants((n, p) => {
          if (n.type.name === o.at && at < 0) at = p + 1;
        });
      }
      if (!o.stay) v.dispatch(v.state.tr.setSelection(Sel.near(d.resolve(at), o.at ? 1 : -1)));
      const t = new DataTransfer();
      for (const [k, x] of Object.entries(data)) if (k !== 'files') t.setData(k, x);
      for (const f of data.files ?? [])
        t.items.add(new File([Uint8Array.from(atob(f.b), (c) => c.charCodeAt(0))], f.n, { type: f.t }));
      v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, o.wait ?? 40));
      const out = [];
      v.state.doc.forEach((n, _p, i) => {
        if (i > 5 && !/^bib/.test(n.type.name)) out.push(n.toJSON());
      });
      return {
        j: JSON.stringify(out),
        body: out,
        tex: __app.toLatex(v.state.doc).tex.split('\\label{sec:x}')[1],
        front: v.state.doc.child(3).textContent,
      };
    },
    [data, o],
  );
const word = (b) =>
  `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><style>p{}</style></head><body lang=EN-US><!--StartFragment-->${b}<!--EndFragment--></body></html>`;
const li = (t, m, l = 1) =>
  `<p class=MsoListParagraph style='text-indent:-.25in;mso-list:l0 level${l} lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>${m}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>${t}<o:p></o:p></p>`;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC',
  SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><path d="M0 0L100 50" stroke="#000"/><text x="10" y="20">Vdc</text></svg>';
let r = await paste({
  'text/html': word(li('First', '·') + li('Nested', 'o', 2) + li('Second', '·') + '<p class=MsoNormal>After</p>'),
  'text/plain': 'x',
});
ok(
  'Word bullet list with a nested level',
  r.body[0].type === 'bullet_list' &&
    r.body[0].content.length === 2 &&
    r.body[0].content[0].content[1]?.type === 'bullet_list' &&
    !/·/.test(r.j),
  r.j,
);
r = await paste({ 'text/html': word(li('One', '1)') + li('Two', '2)')), 'text/plain': 'x' });
ok('Word numbered list', r.body[0].type === 'ordered_list' && r.body[0].content.length === 2, r.j);
r = await paste({
  'text/html': word(
    '<h2>2.1 Method</h2><p class=MsoNormal>Angle <span style=\'font-family:Symbol\'>q</span> and <span style="font-family:Symbol;mso-char-type:symbol">a</span></p>',
  ),
  'text/plain': 'x',
});
ok('typed heading number dropped', /"text":"Method"/.test(r.j), r.j);
ok('Symbol font Greek', /Angle θ and α/.test(r.j.replace(/\\n/g, '')), r.j);
r = await paste({ 'text/html': word(li('One', 'a.') + li('Two', 'b.')), 'text/plain': 'x' });
ok('Word a. b. list', r.body[0].type === 'ordered_list', r.j);
r = await paste({ 'text/html': word(li('One', '·') + li('Two', '1.') + li('Three', '2.')), 'text/plain': 'x' });
ok(
  'bullets then numbers',
  r.body[0].type === 'bullet_list' && r.body[1].type === 'ordered_list' && r.body[1].content.length === 2,
  r.j,
);
await paste({ 'text/plain': 'Some text' });
r = await paste({ 'text/html': word(li('One', '1.') + li('Two', '2.')), 'text/plain': 'x' }, { keep: 1 });
ok(
  'list at the end of a line',
  r.body.length <= 3 && r.body[1].type === 'ordered_list' && r.body[1].content.length === 2,
  r.j,
);
r = await paste({ 'text/html': word('<h2>2 kW Prototype</h2><h2>3 Results</h2>'), 'text/plain': 'x' });
ok('a quantity is not a heading number', /"2 kW Prototype"/.test(r.j) && /"Results"/.test(r.j), r.j);
r = await paste({
  'text/html': word(
    "<p>Text<a style='mso-footnote-id:ftn1' href='#_ftn1' name='_ftnref1'><span class=MsoFootnoteReference>[1]</span></a> more.</p><div style='mso-element:footnote-list'><hr><div style='mso-element:footnote' id=ftn1><p class=MsoFootnoteText><a href='#_ftnref1'>[1]</a> The note.</p></div></div>",
  ),
  'text/plain': 'x',
});
ok('Word footnote', /"footnote","attrs":\{"text":"The note\."/.test(r.j) && r.body.length === 1, r.j);
r = await paste({
  'text/plain':
    'The converter reaches zero-voltage-\nswitching over the full load range of the con-\nverter, and the losses are lower than the ones in other\ndesigns.',
});
ok('real hyphens stay', /zero-voltage-switching/.test(r.j) && /the converter, and/.test(r.j), r.j);
const omml =
  '<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f><m:r><m:t>+</m:t></m:r><m:sSub><m:e><m:r><m:t>V</m:t></m:r></m:e><m:sub><m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>dc</m:t></m:r></m:sub></m:sSub></m:oMath>';
r = await paste({
  'text/html': word(
    `<p class=MsoNormal>Take <!--[if gte msEquation 12]>${omml}<![endif]--><![if !msEquation]><span><img width=30 height=20 src="file:///C:/x/image001.png"></span><![endif]> here</p>`,
  ),
  'text/plain': 'x',
});
ok('Word equation in text', r.tex.includes('$\\frac{a}{b}+V_{\\mathrm{dc}}$') && !/figure/.test(r.j), r.tex);
r = await paste({
  'text/html': word(`<p><!--[if gte msEquation 12]><m:oMathPara>${omml}</m:oMathPara><![endif]--></p>`),
  'text/plain': 'x',
});
ok('Word equation on its own line', /"type":"equation"/.test(r.j), r.j);
r = await paste({
  'text/html': '<p>So <math><mfrac><mi>a</mi><mi>b</mi></mfrac><mo>=</mo><msup><mi>x</mi><mn>2</mn></msup></math></p>',
  'text/plain': 'x',
});
ok('MathML', r.tex.includes('$\\frac{a}{b}=x^{2}$'), r.tex);
r = await paste({
  'text/html':
    '<table><tr><td>Item</td><td align=right>Value</td></tr><tr><td class=xl65>A</td><td align=right>1.5</td></tr></table>',
  'text/plain': 'Item\tValue\nA\t1.5',
});
ok(
  'Excel table keeps right alignment, cursor can leave',
  /"align":"right"/.test(r.j) && r.body.at(-1).type === 'paragraph',
  r.j,
);
const cells = (r) =>
  r.body
    .find((n) => n.type === 'table_block')
    .content[1].content.map((x) =>
      x.content.map((c) => JSON.stringify(c).match(/"text":"([^"]*)"/)?.[1] ?? '').join('|'),
    )
    .join('/');
r = await paste({ 'text/plain': 'a\tb\nc\td' }, { keep: 1, at: 'table_cell' });
ok('Excel text fills cells', cells(r) === 'Item|Value/a|b/c|d', cells(r));
r = await paste(
  { 'text/html': '<table><tr><td>1</td><td>2</td></tr></table>', 'text/plain': '1\t2' },
  { keep: 1, at: 'table_cell' },
);
ok('Excel cells fill cells', cells(r) === 'Item|Value/1|2/c|d', cells(r));
r = await paste({ 'text/plain': 'h1\th2\n1\t2' });
ok('tab-separated text becomes a table', r.body[0].type === 'table_block', r.j);
r = await paste({
  'text/plain':
    'Grid-connected converters are widely used in the con-\nverter stations of modern power systems, and they are\nknown for their high power density. This is the second line\nof the paragraph.',
});
ok(
  'PDF lines are joined and mended',
  r.body.length === 1 && /the converter stations/.test(r.j) && /are known/.test(r.j),
  r.j,
);
r = await paste({ 'text/plain': 'First sentence of the paper.\nSecond one here.' }, { at: 'abstract' });
ok('lines in the abstract are joined with a space', /paper\. Second/.test(r.front), r.front);
r = await paste({ 'text/plain': 'One.\nTwo.' });
ok('short separate lines stay paragraphs', r.body.length === 2, r.j);
r = await paste({ 'text/plain': SVG }, { wait: 1500 });
ok('SVG source as text', /"asset":"pasted/.test(r.j), r.j);
r = await paste(
  {
    files: [
      { n: 'image.png', t: 'image/png', b: PNG },
      { n: 'image.svg', t: 'image/svg+xml', b: btoa(SVG) },
    ],
  },
  { wait: 1200 },
);
ok(
  'PNG and SVG of one picture give one vector figure',
  (r.j.match(/"asset"/g) ?? []).length === 1 && /\.pdf/.test(r.j),
  r.j,
);
const edge = (svg) =>
  page.evaluate((svg) => {
    DataTransfer.prototype.getData = ((g) =>
      function (t) {
        return t === 'image/svg+xml' ? '' : g.call(this, t);
      })((window.__gd ??= DataTransfer.prototype.getData));
    navigator.clipboard.read = () =>
      svg
        ? Promise.resolve([{ types: ['image/svg+xml'], getType: async () => new Blob([svg]) }])
        : Promise.reject(new DOMException('no', 'NotAllowedError'));
  }, svg);
await edge(SVG);
r = await paste({ 'image/svg+xml': SVG, files: [{ n: 'image.png', t: 'image/png', b: PNG }] }, { wait: 1200 });
ok('Edge: drawing read from the other clipboard', (r.j.match(/"asset"/g) ?? []).length === 1 && /\.pdf/.test(r.j), r.j);
await edge('');
r = await paste({ 'image/svg+xml': SVG, files: [{ n: 'image.png', t: 'image/png', b: PNG }] }, { wait: 1200 });
ok('Edge: permission refused keeps the PNG', (r.j.match(/"asset"/g) ?? []).length === 1 && /\.png/.test(r.j), r.j);
await page.evaluate(() => {
  DataTransfer.prototype.getData = window.__gd;
});
r = await paste({ 'image/svg+xml': SVG, files: [{ n: 'image.png', t: 'image/png', b: PNG }] }, { wait: 1200 });
ok(
  'PowerPoint shapes: SVG text wins over the PNG',
  (r.j.match(/"asset"/g) ?? []).length === 1 && /\.pdf/.test(r.j),
  r.j,
);
r = await paste(
  {
    'text/html': word(
      `<p>Text</p><p><img width=100 height=50 src="data:image/png;base64,${PNG}"></p><p class=MsoCaption>Fig. 4. The caption.</p><p>More</p>`,
    ),
    'text/plain': 'x',
  },
  { wait: 500 },
);
ok(
  'picture and caption inside HTML',
  /"asset":"pasted/.test(r.j) &&
    /"caption","content":\[\{"type":"text","text":"The caption\."/.test(r.j) &&
    r.body.length === 3,
  r.j,
);
const hex = Buffer.from(PNG, 'base64').toString('hex');
r = await paste(
  {
    'text/html': word('<p>Text</p><p><img width=100 height=50 src="file:///C:/a/image001.png"></p>'),
    'text/plain': 'x',
    'text/rtf': `{\\rtf1 {\\*\\shppict{\\pict{\\*\\picprop\\shplid1}\\picw10\\pich10\\pngblip\n${hex}}}{\\nonshppict{\\pict\\wmetafile8 ${hex}}}}`,
  },
  { wait: 500 },
);
ok('Word picture read from RTF', /"asset":"pasted/.test(r.j), r.j);
r = await paste(
  {
    'text/html': word('<p>Text</p><p><img width=100 height=50 src="file:///C:/a/image001.png"></p>'),
    'text/plain': 'x',
  },
  { wait: 200 },
);
ok(
  'unreachable picture is reported',
  !/figure/.test(r.j) && /could not be read/.test(await page.textContent('.toast')),
  r.j,
);
await page.evaluate(() => __app.view.focus());
await page.keyboard.press('Control+Shift+C');
await page.keyboard.press('n');
await page.fill(
  'dialog textarea',
  '[1] A. Bee, “First title that is long enough to wrap,” IEEE Trans.\nPower Electron., vol. 1, 2020.\n[2] C. Dee, “Second,” 2021.',
);
await page.click('dialog .primary');
await page.waitForTimeout(80);
const bib = () => page.$$eval('.bibitem', (e) => e.map((x) => x.textContent));
ok(
  'wrapped plain references stay whole',
  (await bib()).filter((t) => /Bee|Dee/.test(t)).length === 2 &&
    (await bib()).some((t) => /Trans\. Power Electron/.test(t)),
  await bib(),
);
await page.keyboard.press('Control+Shift+C');
await page.keyboard.press('n');
await page.fill(
  'dialog textarea',
  'TY  - JOUR\nAU  - Zhao, Biao\nAU  - Song, Qiang\nTI  - Overview of dual-active-bridge\nJO  - IEEE Transactions on Power Electronics\nVL  - 29\nIS  - 8\nSP  - 4091\nEP  - 4106\nPY  - 2014\nDO  - 10.1109/TPEL.2013.2289913\nER  - \n',
);
await page.click('dialog .primary');
await page.waitForTimeout(80);
ok(
  'RIS reference',
  (await bib()).some(
    (t) =>
      t ===
      'B. Zhao and Q. Song, “Overview of dual-active-bridge,” IEEE Trans. Power Electron., vol. 29, no. 8, pp. 4091–4106, 2014, doi: 10.1109/TPEL.2013.2289913.',
  ),
  await bib(),
);
const n0 = (await bib()).length;
await page.keyboard.press('Control+Shift+C');
await page.keyboard.press('n');
await page.fill(
  'dialog textarea',
  '@article{other, author={Zhao, B.}, title={Overview}, doi={10.1109/TPEL.2013.2289913}}',
);
await page.click('dialog .primary');
await page.waitForTimeout(80);
ok('same DOI is one reference', (await bib()).length === n0, n0);
await page.waitForTimeout(600);
await built(page);
ok('paper builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
