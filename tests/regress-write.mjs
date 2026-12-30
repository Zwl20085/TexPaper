// Problems found by drafting: pasting, the equation box, and everyday typing. node tests/regress-write.mjs. Run `npm run build` first. ONLY=a12,a13 runs single steps.
import assert from 'node:assert/strict';
import {
  start,
  step,
  done,
  t,
  p,
  eq,
  fn,
  h,
  ref,
  ul,
  li,
  fig,
  table,
  bib,
  cite,
  put,
  ev,
  body,
  type,
  K,
  W,
  caret,
  select,
  end,
  tab,
  btn,
  tex,
  text,
  build,
  paste,
  picture,
  reopen,
  toast,
  menu,
} from './regress-lib.mjs';
const { page } = await start();
const nums = (c) => page.$$eval(`.${c}`, (e) => e.map((x) => x.dataset.num));
const cells = () =>
  ev(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'table_row') o.push(n.children.map((c) => c.textContent));
    });
    return o;
  });
const refs = () =>
    ev(() => {
      const o = [];
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'bibitem') o.push(n.textContent);
      });
      return o;
    }),
  kinds = async () => (await body()).map((x) => x.split(':')[0]);
const slow = (x) => type(x, 40);

// ---------- pasting ----------
await step('[a3] a figure copied into another paper brings its picture', async () => {
  const a = await picture('mine.png');
  await put([p('First'), fig('fig:m', 'Mine', [a])]);
  await W(900);
  const html = await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.forEach((n, o) => {
      if (n.type.name === 'figure') q = o;
    });
    const s = v.state.doc.slice(q, q + v.state.doc.nodeAt(q).nodeSize);
    return v.serializeForClipboard(s).dom.innerHTML;
  });
  await menu('New');
  await end();
  await paste(html);
  await W(500);
  const ok = await ev(() => {
    let n;
    __app.view.state.doc.descendants((x) => {
      if (x.type.name === 'figure') n = x.attrs.images[0].asset;
    });
    return !!n && !!__app.assets.get(n);
  });
  assert.ok(ok);
  await build();
});
await step('[a12] Excel cells fill the table from the cursor', async () => {
  await put([
    p('Text'),
    table([
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
      ['g', 'h', 'i'],
    ]),
  ]);
  await caret('e', 'at');
  await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.descendants((n, o) => {
      if (n.type.name === 'table_cell' && n.textContent === 'e') q = o + 2;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, q)));
  });
  await paste('<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>', '1\t2\n3\t4');
  assert.deepEqual(await cells(), [
    ['a', 'b', 'c'],
    ['d', '1', '2'],
    ['g', '3', '4'],
  ]);
});
await step('[a13] a pasted copy above the original does not take over its references', async () => {
  await put([h('Method', 'sec:m'), p('How it works.'), p('See ', ref('sec:m'), '.')]);
  const html = await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.forEach((n, o) => {
      if (n.attrs.id === 'sec:m') q = o;
    });
    return v.serializeForClipboard(v.state.doc.slice(q, q + v.state.doc.nodeAt(q).nodeSize)).dom.innerHTML;
  });
  await caret('Introduction', 'at');
  await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.forEach((n, o) => {
      if (n.attrs.id === 'sec:m') q = o;
    });
    const S = Object.getPrototypeOf(window.TS);
    v.dispatch(v.state.tr.insert(q, __app.schema.nodes.paragraph.create()));
    v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(q + 1))));
  });
  await paste(html);
  assert.deepEqual(await nums('xref'), ['Section III']);
});
await step('[a20] lists from Word stay lists', async () => {
  const b = (x) =>
    `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span></span><![endif]>${x}</p>`;
  await paste(
    `<html xmlns:w="urn:schemas-microsoft-com:office:word"><body>${b('first')}${b('second')}</body></html>`,
    '· first\n· second',
  );
  assert.ok((await kinds()).includes('bullet_list'), JSON.stringify(await body()));
  assert.doesNotMatch(await text(), /·/);
});
await step('[a21] an equation from Word arrives, and a lost picture is announced', async () => {
  await paste(
    '<html xmlns:m="http://schemas.microsoft.com/office/2004/12/omml"><body><p class=MsoNormal>Here <!--[if gte msEquation 12]><m:oMath><m:r><m:t>a=b+c</m:t></m:r></m:oMath><![endif]--><![if !msEquation]><img width=40 height=20 src="file:///C:/tmp/image001.png"><![endif]> it is.</p></body></html>',
    'Here  it is.',
  );
  assert.match(await tex(), /a\s*=\s*b\s*\+\s*c/);
  await paste(
    '<html><body><p class=MsoNormal>Picture <img width=40 height=20 src="file:///C:/tmp/image002.png"> gone</p></body></html>',
    'Picture gone',
  );
  await W(300);
  assert.match(await toast(), /picture/i);
});
await step('[a22] letters in the Symbol font become Greek', async () => {
  await paste(
    "<html><body><p class=MsoNormal>angle <span style='font-family:Symbol'>q</span> here</p></body></html>",
    'angle q here',
  );
  assert.match(await text(), /angle θ here/);
});
await step('[a23] lines copied from a PDF are joined', async () => {
  await paste('', 'The proposed con-\nverter keeps the output voltage\nconstant while the load changes.');
  assert.deepEqual(
    (await body()).filter((x) => /proposed/.test(x)),
    ['paragraph: The proposed converter keeps the output voltage constant while the load changes.'],
  );
});
await step('[a24] right-aligned Excel cells stay right-aligned', async () => {
  await put([p()]);
  await paste(
    '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table><tr><td>Name</td><td>Load</td></tr><tr><td>Half</td><td align=right>12</td></tr></table></body></html>',
    'Name\tLoad\nHalf\t12',
  );
  assert.equal(
    await ev(() => {
      let a;
      __app.view.state.doc.descendants((n) => {
        if (/^table_(cell|header)$/.test(n.type.name) && n.textContent === '12') a = n.attrs.align;
      });
      return a;
    }),
    'right',
  );
});
const bibtex = (k) =>
  `@article{${k}, author={Doe, Ann}, title={A made-up converter}, journal={IEEE Trans. Test}, year={2021}, volume={3}, doi={10.1000/xyz.1}}`;
const add = async (x) => {
  await K('Control+Shift+c', 'n');
  await page.fill('dialog textarea', x);
  await page.click('dialog .primary');
  await W(120);
};
await step('[a25] the same paper with another key is not added twice', async () => {
  await type('One ');
  await add(bibtex('9876543'));
  await type(' two ');
  await add(bibtex('doe2021made'));
  assert.equal((await refs()).length, 1);
});
await step('[a34] numbered references copied from a PDF stay whole', async () => {
  await type('One ');
  await add(
    '[1] A. Doe, “A first made-up title that runs over the\nend of the line,” IEEE Trans. Test, vol. 1, 2020.\n[2] B. Roe, “A second made-up title that also\nwraps,” IEEE Trans. Test, vol. 2, 2021.',
  );
  const r = await refs();
  assert.equal(r.length, 2, JSON.stringify(r));
  assert.match(r[1], /also wraps/);
});
await step('[a35] RIS records are read', async () => {
  await type('One ');
  await add('TY  - JOUR\nAU  - Doe, Ann\nTI  - A made-up title\nT2  - IEEE Trans. Test\nPY  - 2020\nVL  - 4\nER  - ');
  const r = await refs();
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.match(r[0], /made-up title/);
});
await step('[a40] words with a real hyphen keep it when lines are joined', async () => {
  await paste(
    '',
    'We use a zero-voltage-\nswitching converter that keeps the losses low at\nevery load of the test bench.',
  );
  assert.match(await text(), /zero-voltage-switching/);
});
await step('[a110] a list pasted into a caption keeps its spaces', async () => {
  await put([
    p('Text'),
    table([
      ['a', 'b'],
      ['1', '2'],
    ]),
  ]);
  await caret('Ratings');
  await paste('<p>First line</p><p>Second line</p><ul><li>point</li></ul>', 'First line\nSecond line\npoint');
  assert.match(await text(), /First line Second line point/);
});

// ---------- the equation box ----------
/** Opens the box, types slowly like a person, presses OK, and gives the LaTeX. */
const typed = async (x, before = async () => {}) => {
  await put([p('Text')]);
  await K('Control+Shift+e');
  await page.waitForSelector('dialog math-field');
  await W(250);
  await slow(x);
  await before();
  await W(80);
  await page.click('dialog .primary');
  await W(100);
  return ev(() => {
    let a = '';
    __app.view.state.doc.descendants((n) => {
      if (/^(equation|inline_math)$/.test(n.type.name)) a = n.attrs.latex;
    });
    return a;
  });
};
await step('[a28] di/dt typed in the equation box builds', async () => {
  const x = await typed('di/dt');
  assert.doesNotMatch(x, /differentialD/);
  await build();
});
await step('[a29] words in an index stay words', async () => {
  for (const [k, w] of [
    ['V_in', 'in'],
    ['E_int', 'int'],
    ['V_max', 'max'],
  ]) {
    const x = await typed(k);
    assert.match(x, new RegExp(`_\\{?\\\\(mathrm|text)\\{${w}\\}|_\\{${w}\\}`), `${k} gives ${x}`);
  }
});
await step('[a30] an absolute value is kept', async () => {
  assert.match(await typed('a=|x|'), /x/);
});
await step('[a31] \\frac typed, then OK, is not dropped', async () => {
  assert.match(await typed('\\frac'), /\\frac/);
});
await step('[a32] an operator ends the index', async () => {
  const x = await typed('V_dc=nV');
  assert.match(x, /_\{?(\\mathrm\{)?dc\}+\s*=/, x);
});
await step('[a41] 3xx4 gives a times sign', async () => {
  assert.match(await typed('3xx4'), /3\s*\\times\s*4/);
});

// ---------- everyday typing ----------
await step('[a33] a deleted section leaves no empty numbered heading', async () => {
  await put([
    h('First', 'sec:a'),
    p('Text one.'),
    h('Second', 'sec:b'),
    p('Text two.'),
    h('Third', 'sec:c'),
    p('Text three.'),
  ]);
  await select('Second', 'Text two.');
  await K('Delete');
  assert.doesNotMatch(await tex(), /\\section\{\s*\}/);
  assert.match(await tex(), /\\section\{Third\}/);
});
await step('[a38] a click on a picture selects the figure, and Delete removes it', async () => {
  const a = await picture();
  await put([p('Before'), fig('fig:p', 'Cap', [a]), p('After')]);
  await W(300);
  await page.click('.fig img');
  await W(100);
  await K('Delete');
  assert.ok(!(await kinds()).includes('figure'));
});
await step('[a42] typing behind the End key goes into the paragraph', async () => {
  await put([p('A sentence at the end.')]);
  await caret('A sentence', 'at');
  await K('End');
  await type(' More');
  assert.match((await body())[0], /end\. More$/);
  assert.deepEqual(await refs(), []);
});
await step('[a71] Ctrl+Z first takes back only the automatic change', async () => {
  await slow('The gain depends on \\theta ');
  assert.match(await text(), /depends on θ/);
  await K('Control+z');
  assert.match(await text(), /The gain depends on/);
});
await step('[a81] Ctrl+Enter breaks the page, Tab and fixed spaces are kept', async () => {
  await type('Before');
  await K('Control+Enter');
  await type('after');
  assert.match(await tex(), /\\(clearpage|newpage)/);
  assert.doesNotMatch(await text(), /Beforeafter/);
  await K('Enter');
  await type('B');
  await K('Tab');
  await type('C');
  assert.doesNotMatch(await text(), /BC/);
  await K('Enter');
  await type('5');
  await K('Control+Shift+Space');
  await type('kW');
  assert.match(await tex(), /5(~|\\,|\u00a0)kW/);
});
await step('[a82] a number typed before a caption is dropped', async () => {
  const a = await picture();
  await put([p('Text'), fig('fig:p', 'Placeholder', [a])]);
  await select('Placeholder');
  await type('Fig. 1. Efficiency curve');
  await end();
  await W(100);
  assert.match(await tex(), /\\caption\{Efficiency curve\}/);
});
await step('[a83] headings numbered by hand become headings', async () => {
  await type('Text.');
  for (const x of ['II. Topology', 'A. Boost Stage']) {
    await K('Enter');
    await type(x);
  }
  await K('Enter');
  await type('Text goes on.');
  const x = await tex();
  assert.match(x, /\\section\{Topology\}/);
  assert.match(x, /\\subsection\{Boost Stage\}/);
});
await step('[a87] an initial at the start of a sentence makes no heading', async () => {
  await type('Text.');
  await K('Enter');
  await type('A. Smith proposed a converter.');
  await K('Enter');
  await type('More.');
  assert.doesNotMatch(await tex(), /\\(sub)*section\{(A\. )?Smith/);
  assert.match(await text(), /A\. Smith proposed/);
});
await step('[a89] common words of the field are not marked as misspelled', async () => {
  await type('The preregulator needs no postprocessing and iductance is wrong here.');
  await W(2500);
  const m = await ev(() => {
    const o = [];
    for (const e of document.querySelectorAll('.doc .typo')) o.push(e.textContent);
    return o;
  });
  assert.ok(
    m.some((x) => /iductance/.test(x)),
    JSON.stringify(m),
  );
  assert.ok(!m.some((x) => /preregulator|postprocessing/.test(x)), JSON.stringify(m));
});
await step('[a109] an empty row in a table with one column is kept', async () => {
  await put([p('Text'), table([['Name'], ['one'], [''], ['two']])]);
  await reopen();
  assert.equal((await cells()).length, 4);
});
void t;
void eq;
void ul;
void li;
void bib;
void cite;
void tab;
void btn;
const replace = async (find, by, ...how) => {
  await K('Control+h');
  await page.fill('input[aria-label="Find"]', find);
  await page.fill('input[aria-label="Replace with"]', by);
  for (const x of how) {
    await page.click(`button:text-is("${x}")`);
    await W(60);
  }
  await K('Escape');
};
await step('[a122] Replace goes on to the next place', async () => {
  await put([p('The loss is low. The loss is high.'), p('Mosfet one. Mosfet two.')]);
  await replace('loss', 'power loss', 'Replace', 'Replace');
  await replace('Mosfet', 'MOSFET', 'Replace', 'Replace');
  assert.deepEqual(await body(), [
    'paragraph: The power loss is low. The power loss is high.',
    'paragraph: MOSFET one. MOSFET two.',
  ]);
});
await step('[a123] Replace all leaves the commands in a footnote formula alone', async () => {
  await put([p('Here is some text', fn('This text gives $V_{\\text{in}}$.'), '.')]);
  await replace('text', 'word', 'Replace all');
  const x = await tex();
  assert.match(x, /some word/);
  assert.match(x, /This word gives/);
  assert.match(x, /\\text\{in\}/);
  await build();
});
await step('[a124] a section pasted right before a title leaves the title a title', async () => {
  for (const key of ['Control+x', 'Control+c']) {
    await put([
      p('Start.'),
      h('Alpha', 'sec:a'),
      p('Alpha text.'),
      h('Beta', 'sec:b'),
      p('Beta text.'),
      h('Gamma', 'sec:g'),
      p('See ', ref('sec:a'), '.'),
    ]);
    await select('Beta', 'Beta text.');
    await K(key);
    await caret('Alpha', 'at');
    await K('Control+v');
    await W(200);
    assert.deepEqual(
      (await body()).slice(0, 5),
      ['paragraph: Start.', 'heading: Beta', 'paragraph: Beta text.', 'heading: Alpha', 'paragraph: Alpha text.'],
      key,
    );
    assert.deepEqual(await nums('xref'), ['Section III'], key);
  }
});
await step('[a126] references in a footnote still follow after opening', async () => {
  const src =
    '\\documentclass[journal]{IEEEtran}\n\\begin{document}\n\\title{T}\\author{A}\\maketitle\n\\section{One}\\label{sec:one}\nFirst text \\cite{a}.\\footnote{See Section~\\ref{sec:two} and \\cite{b}.}\n\n\\section{Two}\\label{sec:two}\nSecond text.\n\\begin{thebibliography}{9}\\bibitem{c} Third. \\bibitem{a} First. \\bibitem{b} Second.\\end{thebibliography}\n\\end{document}';
  await ev(async (x) => __app.open(new File([x], 'x.tex')), src);
  await W(200);
  const note = async () => /\\footnote\{(.*?)\}\\?/.exec(await tex())[0];
  const was = await note();
  await caret('Second text.');
  await K('Home', 'ArrowUp', 'Home', 'Enter', 'ArrowUp');
  await type('New');
  await W(200);
  const now = await note();
  assert.ok(/\\ref/.test(now) || now !== was, `the footnote still says ${now}`);
});
await step('[a128] after Find the cursor is at the words found', async () => {
  await put([p('The cursor starts here.'), p('Some words between.'), p('Needle is found here.')]);
  await caret('starts');
  await K('Control+f');
  await page.fill('input[aria-label="Find"]', 'Needle');
  await K('Enter', 'Escape');
  await W(100);
  assert.match(await ev(() => __app.view.state.selection.$from.parent.textContent), /Needle/);
});
await step('[a130] typing goes on behind a table pasted at the end of the text', async () => {
  const T = '<table><tr><th>Item</th><th>Value</th></tr><tr><td>Power</td><td>1</td></tr></table>',
    from = () =>
      ev(() => {
        const $ = __app.view.state.selection.$from;
        return $.node(1).type.name;
      });
  await put([p('Last text.')], { refs: [bib('r1', 'A made-up entry.')] });
  await caret('Last text.');
  await K('Enter');
  await paste(T, 'Item\tValue\nPower\t1');
  await W(150);
  await type('More words');
  const paper = await from();
  await put([p('Last text.')]);
  await caret('Last text.');
  await paste(T, 'Item\tValue\nPower\t1');
  await W(150);
  await type('More words');
  assert.deepEqual([paper, await from()], ['paragraph', 'paragraph']);
});
await step('[a131] words typed after an equation is inserted or edited do not replace it', async () => {
  const box = async (x) => {
    await page.waitForSelector('dialog math-field');
    await W(700);
    await K('End');
    await type(x, 15);
    await page.click('dialog .primary');
    await W(250);
  };
  await put([p('Text before.')]);
  await caret('Text before.');
  await K('Enter', 'Control+Shift+e');
  await box('x=1');
  await type('where');
  const fresh = await kinds();
  await put([p('Text before.'), eq('a=b'), p('End.')]);
  await page.locator('.doc .katex-display').first().dblclick();
  await box('+c');
  await type('where');
  assert.deepEqual([fresh.includes('equation'), (await kinds()).includes('equation')], [true, true]);
});
await step('[a143] a formula typed between $$ and $$ is there', async () => {
  const bad = [];
  for (const [before, x] of [
    ['', '$$P=1$$'],
    ['We get ', '$$P=1$$ here'],
  ]) {
    await put([p('Text before.')]);
    await caret('Text before.');
    await K('Enter');
    await type(before + x, 15);
    await W(100);
    const s = await tex();
    if (!/P ?= ?1/.test(s) || s.includes('\ufffc')) bad.push(before + x);
  }
  if (bad.length) throw new Error(`the formula is gone: ${bad.join(' | ')}`);
});
await done();
