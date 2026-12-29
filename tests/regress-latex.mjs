// Problems found by drafting, in the LaTeX, the PDF and the saved file: node tests/regress-latex.mjs. Run `npm run build` first. ONLY=a4,a5 runs single steps.
import assert from 'node:assert/strict';
import {
  start,
  step,
  done,
  t,
  p,
  br,
  im,
  eq,
  h,
  raw,
  ref,
  cite,
  fn,
  ul,
  fig,
  table,
  bib,
  put,
  ev,
  type,
  K,
  W,
  caret,
  tab,
  btn,
  tex,
  build,
  reopen,
  openAgain,
  picture,
  toast,
} from './regress-lib.mjs';
const { page } = await start();
const has = (x, r) => assert.match(x, r),
  not = (x, r) => assert.doesNotMatch(x, r),
  nums = (c) => page.$$eval(`.${c}`, (e) => e.map((x) => x.dataset.num));

await step('[a4] a table row that starts with a bracket builds', async () => {
  await put([
    p('Text'),
    table([
      ['Ref', 'Gain'],
      ['[12]', '*1'],
      ['[13]', '2'],
    ]),
  ]);
  await build();
  await reopen();
});
await step('[a5] a line break inside a table cell builds', async () => {
  await put([
    p('Text'),
    table([
      [[p('Switching', br, 'frequency')], 'Unit'],
      ['100', 'kHz'],
    ]),
  ]);
  await build();
  await reopen(false);
});
await step('[a6] a line break at the start of a paragraph builds', async () => {
  await put([p('Text'), p(br, 'Next line')]);
  await build();
});
await step('[a7] a percent sign in an equation is printed', async () => {
  await put([p('Here ', im('\\eta = 98.5%'), ' is high.'), eq('\\eta = 98.5%')]);
  assert.equal((await tex()).match(/98\.5\\%/g).length, 2);
  await build();
});
await step('[a8] Greek and signs pasted into equations build', async () => {
  await put([p('At ', im('θ = 30'), ' we see'), eq('Ω − μ ≤ Δ′')]);
  await build();
});
await step('[a9] an empty line in an equation builds', async () => {
  await put([p('Text'), eq('a = 1\n\n+ 2')]);
  await build();
});
await step('[a10] whole environments and labels pasted into the equation box build', async () => {
  await put([
    p('Text'),
    eq('\\begin{align}\na &= b \\\\\nc &= d\n\\end{align}', 'eq:a'),
    eq('\\begin{equation}x = y\\label{eq:own}\\end{equation}', 'eq:b'),
    eq('p = q \\label{stray}', 'eq:c'),
  ]);
  await build();
});
await step('[a11] commands that only the screen knows build too', async () => {
  await put([p('An angle of ', im('30\\degree'), '.'), eq('T = 25\\degree')]);
  await build();
});
await step('[a14] a table longer than a page goes on', async () => {
  await put([p('Text'), table(Array.from({ length: 100 }, (_, i) => [`Row ${i}`, `${i}`]))]);
  not((await build(null)).log, /Float too large/);
});
await step('[a16] a list point that starts with a bracket keeps it', async () => {
  await put([p('Text'), ul('[12] uses a filter', 'plain')]);
  await build();
  not(await tex(), /\\item\s*\[/);
  await reopen();
});
await step('[a17] the large first letter comes for words with a hyphen or a slash', async () => {
  for (const x of [
    'DC-DC converters are common.',
    'Grid-connected inverters are common.',
    'GaN/SiC devices are fast.',
    'Three–phase systems are common.',
  ]) {
    await put([p(x)]);
    has(await tex(), /\\IEEEPARstart/);
  }
  await build();
});
await step('[a18] a reference to an appendix says Appendix', async () => {
  await put([p('See ', ref('app:a'), '.'), h('Proof', 'app:a', 1, 'appendix'), p('Text')]);
  assert.deepEqual(await nums('xref'), ['Appendix A']);
});
await step('[a19] formulas in subfigure captions and footnotes are formulas', async () => {
  const a = await picture('a.png'),
    b = await picture('b.png');
  await put([
    p('Text', fn('With $v_{dc}$ held')),
    fig('fig:a', 'Two', [
      { asset: a, width: 0.48, sub: 'Voltage $v_{dc}$' },
      { asset: b, width: 0.48, sub: 'Current' },
    ]),
  ]);
  const x = await tex();
  not(x, /\\\$v/);
  assert.equal(x.match(/\$v_\{dc\}\$/g).length, 2);
  await build();
});
await step('[a26] signs that authors type are all printed', async () => {
  await put([p('A ∆ B 25 ℃ s⁻¹ x⁴ x₀ ‖ ∙ ≜ ∗ ℓ 𝑉 one，two')]);
  assert.deepEqual(await ev(() => __app.toLatex(__app.view.state.doc).unsupported), []);
  await build();
});
await step('[a28] di/dt from the equation box builds', async () => {
  await put([p('Text'), eq('v = L\\frac{di}{\\differentialD t} + \\exponentialE^{\\imaginaryI x}')]);
  await build();
});
await step('[a59] page breaks and space written as LaTeX survive saving', async () => {
  await put([p('Text'), raw('\\clearpage'), p('More'), raw('\\vspace{1mm}'), p('End')]);
  const n = async () =>
    ev(() => {
      let k = 0;
      __app.view.state.doc.descendants((x) => {
        if (/^raw/.test(x.type.name)) k++;
      });
      return k;
    });
  await reopen();
  assert.equal(await n(), 2);
});
await step('[a61] an algorithm block builds without adding a package first', async () => {
  await put([
    p('Text'),
    raw(
      '\\begin{algorithm}\n\\caption{Search}\n\\begin{algorithmic}\n\\STATE $i \\leftarrow 0$\n\\end{algorithmic}\n\\end{algorithm}',
    ),
  ]);
  await build();
});
await step('[a64] an environment that is never closed does not stop the PDF', async () => {
  await put([p('First words'), raw('\\begin{center}\nNever closed'), p('Last words')]);
  const b = await build(null);
  has(b.status, /Left out of the PDF/);
  assert.ok(await ev(() => !!__app.build.pdf));
});
await step('[a65] numbers with units line up at the point', async () => {
  await put([
    p('Text'),
    table([
      ['Load', 'Efficiency'],
      ['Half', '96.5 %'],
      ['Full', '97 %'],
    ]),
  ]);
  await caret('96.5');
  await tab('Table');
  await btn('Auto align');
  const x = await page.$$eval('.doc td', (c) =>
    c
      .filter((e) => /%/.test(e.textContent))
      .map((e) => {
        const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) {
          const i = /9[67]/.exec(n.data);
          if (i) {
            const r = document.createRange();
            r.setStart(n, i.index);
            r.setEnd(n, i.index + 2);
            return r.getBoundingClientRect().right;
          }
        }
        return 0;
      }),
  );
  assert.ok(Math.abs(x[0] - x[1]) < 1, JSON.stringify(x));
  await build();
});
await step('[a66] a font size on the first paragraph keeps the large first letter', async () => {
  await put([p(t('The converter is small and it is fast.', { type: 'size', attrs: { pt: 9 } }))]);
  has(await tex(), /\\IEEEPARstart/);
  await build();
});
await step('[a69] a figure drawn in LaTeX keeps its content', async () => {
  await put([
    p('Text'),
    raw(
      '\\begin{figure*}\n\\centering\n\\fbox{\\parbox{0.9\\textwidth}{Drawn wide box}}\n\\caption{A drawing}\n\\label{fig:draw}\n\\end{figure*}',
    ),
  ]);
  await reopen(false);
  has(await tex(), /Drawn wide box/);
});
await step('[a70] figures written in LaTeX are counted', async () => {
  const a = await picture();
  await put([
    p('See ', ref('fig:n'), '.'),
    raw('\\begin{figure}\n\\centering\\rule{1cm}{1cm}\n\\caption{Drawn}\n\\label{fig:d}\n\\end{figure}'),
    fig('fig:n', 'Normal', [a]),
  ]);
  assert.match((await nums('xref'))[0], /2$/);
  await build();
});
await step('[a72] Greek with an index and a power, typed in the text', async () => {
  await type('The angle \\theta_1^2 and \\theta_1\\theta_2 end');
  not(await tex(), /textbackslash/);
  not(await ev(() => __app.view.state.doc.textContent), /\\theta/);
  await build();
});
await step('[a73] a LaTeX block that ends in a comment stays apart from the next paragraph', async () => {
  await put([p('Text'), raw('\\foo{a} % note'), p('Next paragraph.')]);
  await openAgain();
  assert.equal(
    await ev(() => {
      let k = 0;
      __app.view.state.doc.forEach((n) => {
        if (n.textContent === 'Next paragraph.') k++;
      });
      return k;
    }),
    1,
  );
});
await step('[a75] equations inserted as LaTeX code are counted', async () => {
  await put([p('See ', ref('eq:n'), '.'), p()]);
  await tab('Insert');
  await btn('LaTeX code');
  await page.fill('dialog textarea', '\\begin{equation}\na = b \\label{eq:first}\n\\end{equation}');
  await page.click('dialog .primary');
  await W(150);
  assert.equal(
    await ev(() => {
      let k = 0;
      __app.view.state.doc.forEach((n) => {
        if (n.type.name === 'equation') k++;
      });
      return k;
    }),
    1,
  );
});
await step('[a76] two captions in one LaTeX figure have their own numbers', async () => {
  await put([
    p('See ', ref('fig:l'), ' and ', ref('fig:r'), '.'),
    raw(
      '\\begin{figure}\n\\begin{minipage}{0.45\\columnwidth}\\rule{1cm}{1cm}\\caption{Left}\\label{fig:l}\\end{minipage}\\begin{minipage}{0.45\\columnwidth}\\rule{1cm}{1cm}\\caption{Right}\\label{fig:r}\\end{minipage}\n\\end{figure}',
    ),
  ]);
  assert.deepEqual(
    (await nums('xref')).map((x) => x.slice(-1)),
    ['1', '2'],
  );
});
await step('[a77] every numbered line of an align keeps its number and label', async () => {
  await put([p('Text'), p()]);
  await tab('Insert');
  await btn('LaTeX code');
  await page.fill('dialog textarea', '\\begin{align}\na &= b \\label{eq:p}\\\\\nc &= d \\label{eq:r}\n\\end{align}');
  await page.click('dialog .primary');
  await W(150);
  const x = await tex();
  has(x, /eq:p/);
  has(x, /eq:r/);
  assert.deepEqual(await nums('eq'), ['(1)', '(2)']);
  await build();
});
await step('[a84] several spaces and empty lines are kept', async () => {
  await put([p('One   two'), p(), p(), p('Three')]);
  await reopen();
  assert.equal((await ev(() => __app.view.state.doc.textContent)).includes('One   two'), true);
  await build();
});
await step('[a88] a font size on part of the first paragraph is kept for the first word', async () => {
  await put([p(t('Small words', { type: 'size', attrs: { pt: 8 } }), ' and then the usual ones follow here.')]);
  await reopen();
  await build();
});
await step('[a15] a reference to something deleted is reported', async () => {
  await put([p('See ', ref('fig:gone'), '.')]);
  has((await build(null)).status, /deleted/);
});
await step('[a39] minus signs and ticks of a plot saved as SVG reach the PDF', async () => {
  // The way Matplotlib writes text and ticks: shapes in <defs>, drawn by <use>, the minus sign scaled by 1/64 and far outside its own box. The second picture has the same shapes without <use>, so both must print the same.
  const minus = '<path id="m" d="M 678 2272 L 4684 2272 L 4684 1741 L 678 1741 z" transform="scale(0.015625)"/>',
    tick = '<path id="t" d="M 0 0 L 0 27" style="stroke:#000;stroke-width:4"/>',
    wrap = (defs, a, b) =>
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="0 0 200 100">${defs}<rect width="200" height="100" fill="#fff"/><g transform="translate(20 60) scale(1 -1)">${a}</g><g transform="translate(150 40)">${b}</g></svg>`;
  const dark = async (svg) => {
    await put([p('Text')]);
    if (svg)
      await page.evaluate((x) => {
        const d = new DataTransfer();
        d.items.add(new File([x], 'plot.svg', { type: 'image/svg+xml' }));
        document
          .querySelector('.doc')
          .dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
      }, svg);
    await W(1500);
    await build();
    return ev(() => {
      const c = __app.pdf.canvas(0),
        d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 200) n++;
      return n;
    });
  };
  const none = await dark(''),
    shared = await dark(wrap(`<defs>${minus}${tick}</defs>`, '<use xlink:href="#m"/>', '<use xlink:href="#t"/>')),
    direct = await dark(wrap('', minus, tick));
  assert.ok(direct > none + 200, `the plot is not on the page: ${none}, ${direct}`);
  assert.ok(
    Math.abs(shared - direct) < 0.03 * (direct - none),
    `dark points: ${none} without the plot, ${direct} with it, ${shared} with shared shapes`,
  );
});
void K;
void cite;
void bib;
void toast;
await done();
