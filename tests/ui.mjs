// Page setup, headers, sizes, spacing, tables, wide figures and journal papers, by hand in a real window. node tests/ui.mjs [out-dir]
import { fileDo } from './file-menu.mjs';
import path from 'node:path';
import { serve, launch } from './e2e.mjs';
const out = process.argv[2] || '.',
  s = serve();
const { browser, page, errors } = await launch(s.url);
page.setDefaultTimeout(6000);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const ev = (f, a) => page.evaluate(f, a),
  tex = () => ev(() => __app.toLatex(__app.view.state.doc).tex),
  lay = () => ev(() => __app.view.state.doc.attrs.layout ?? {}),
  W = (t) => page.waitForTimeout(t);
const tab = (t) => page.click(`.tab:has-text("${t}")`),
  need = async (b) => {
    // Wider letters fold a group into one button, as in a narrow window: then that button comes first.
    if (!(await b.isVisible()))
      await b.locator('xpath=ancestor::*[contains(@class, "group")][1]').locator('.fold').click();
    return b;
  },
  btn = async (l) => (await need(page.locator(`.pane:not([hidden]) button[aria-label="${l}"]`).first())).click(),
  sel = async (l, v) =>
    (await need(page.locator(`.pane:not([hidden]) select[aria-label="${l}"]`).first())).selectOption(v);
const caret = (t, end = true) =>
  ev(
    ([t, end]) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, pos) => {
        if (p < 0 && n.isText && n.text.includes(t)) p = pos + n.text.indexOf(t) + (end ? t.length : 0);
      });
      const Sel = Object.getPrototypeOf(v.state.selection.constructor);
      v.dispatch(v.state.tr.setSelection(Sel.near(v.state.doc.resolve(p))));
      v.focus();
    },
    [t, end],
  );
const same = async (n) => {
  const a = await tex();
  await ev(async (x) => {
    await __app.open(new File([x], 'a.tex'));
  }, a);
  const b = await tex();
  ok(
    `${n}: save and open gives the same file`,
    a === b,
    a
      .split('\n')
      .map((l, i) => [l, b.split('\n')[i]])
      .filter(([x, y]) => x !== y)
      .slice(0, 2),
  );
};
const built = async () => {
  for (let i = 0; i < 60; i++) {
    await W(150);
    const t = await page.textContent('.status .build');
    if (/built|problem|could not|wide/i.test(t)) {
      await W(900);
      const u = await page.textContent('.status .build');
      if (u === t) return u;
    }
  }
  return 'timeout';
};

// a long paper, to have several pages
await ev(async () => {
  const S = __app.schema,
    N = S.nodes,
    t = (x) => S.text(x),
    p = (x) => N.paragraph.create(null, t(x)),
    L =
      'The converter is used in many chargers and it has a high gain with low loss, which is why it is studied here. ';
  const kids = [
    N.title.create(null, t('Layout test')),
    N.authors.create(null, t('A. Author')),
    N.thanks.create(null, p('Received.')),
    N.abstract.create(null, t(L)),
    N.keywords.create(null, t('gain, loss')),
    N.heading.create({ id: 's1' }, t('Introduction')),
    p('Alpha start. ' + L),
  ];
  for (let i = 0; i < 60; i++) kids.push(p(L.repeat(3)));
  kids.push(p('Target paragraph here.'), N.bibliography.create());
  await __app.setDoc(N.doc.create({ journal: 'IEEE TRANSACTIONS ON POWER ELECTRONICS', issue: 'VOL. 1' }, kids));
});
await W(400);
const heads = () => ev(() => [...document.querySelectorAll('.sheets .hh .ht')].map((e) => e.textContent)),
  feet = () => ev(() => [...document.querySelectorAll('.sheets .ff')].map((e) => e.textContent));
let hs = await heads();
ok('every sheet has a header', hs.length >= 3 && hs.every((x) => x === hs[0]), hs);
ok(
  'headers sit above the text of their sheet',
  await ev(() => {
    const d = document.querySelector('.doc').getBoundingClientRect(),
      k = d.width / 612;
    return [...document.querySelectorAll('.hh')].every((e, i) => {
      const y = (e.getBoundingClientRect().top - d.top) / k - i * 808;
      return y > 10 && y < 40;
    });
  }),
);
const edit = async (q, i, text) => {
  const e = (await page.$$(q))[i];
  await e.scrollIntoViewIfNeeded();
  await e.dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await W(80);
};
await edit('.hh', 1, 'MY JOURNAL, VOL. 7, NO. 2');
hs = await heads();
ok(
  'a header edit reaches all pages',
  hs.every((x) => x === 'MY JOURNAL, VOL. 7, NO. 2'),
  hs,
);
await tab('Layout');
await btn('Different odd and even pages');
await edit('.hh', 2, 'AUTHOR et al.: LAYOUT');
await btn('Different first page');
await edit('.hh', 0, 'FIRST PAGE ONLY');
hs = await heads();
ok(
  'first, odd and even headers differ',
  hs[0] === 'FIRST PAGE ONLY' && /^MY J/.test(hs[1]) && /^AUTHOR/.test(hs[2]),
  hs,
);
await edit('.ff', 1, 'Draft of today');
await sel('Page number', 'footer');
await W(80);
ok('footer and page number', (await feet())[1].replace(/\s/g, '') === 'Draftoftoday2', await feet());
await same('headers');
ok('LaTeX builds with them', /built/.test(await built()));
await page.keyboard.press('Control+z');
await sel('Paper size', 'a4');
await sel('Line spacing of the whole paper', '1.5');
await W(300);
ok(
  'A4 page',
  await ev(() => {
    const r = document.querySelector('.page').getBoundingClientRect();
    return Math.abs(r.width - 595.28 / 0.75) < 3;
  }),
);
await same('A4');
let b = await built();
ok('A4 builds', /built/.test(b), b);
await page.screenshot({ path: path.join(out, 'ui-a4.png') });
await sel('Paper size', 'letter');
await sel('Line spacing of the whole paper', '1');

// text
await caret('Alpha start.');
await page.keyboard.type(' The angle \\theta and \\Delta, not \\nothing here.');
ok(
  '\\theta gives a plain letter',
  /angle θ and Δ, not \\nothing/.test(await ev(() => __app.view.state.doc.textContent)),
);
await tab('Home');
await caret('Target paragraph', false);
for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
await W(60);
await sel('Font size', '14');
ok(
  'font size',
  /\\fontsize\{14\}/.test(await tex()) || /14/.test((await tex()).split('\n').find((l) => /Target/.test(l)) ?? ''),
  (await tex()).split('\n').find((l) => /Target/.test(l)),
);
await page.keyboard.press('Control+e');
await sel('Line spacing', '1.5');
await btn('Paragraph settings');
await page.fill('dialog input >> nth=1', '12');
await page.click('dialog .primary');
await W(100);
ok(
  'alignment, spacing, before',
  /align=center,line=1\.5,before=12/.test(await tex()),
  (await tex()).match(/parfmt\}\{[^}]*/g),
);
await same('formats');

// table
await caret('Target');
await page.keyboard.press('End');
await page.keyboard.press('Enter');
await tab('Insert');
await btn('Table');
await page.click('.tgrid button[aria-label="4 rows, 3 columns"]');
await W(100);
await ev(() => {
  const v = __app.view,
    S = __app.schema;
  const d = [
    ['Item', 'Value', 'Remark'],
    ['Voltage', '400', 'A long remark that needs room to breathe'],
    ['Current', '12.5', 'Short'],
    ['Loss', '0.25', 'Another remark of some length here'],
  ].flat();
  const at = [];
  v.state.doc.descendants((n, p) => {
    if (/^table_(cell|header)$/.test(n.type.name)) at.push(p + 2);
  });
  let tr = v.state.tr;
  for (let i = at.length - 1; i >= 0; i--) tr = tr.insertText(d[i], at[i]);
  v.dispatch(tr);
});
await caret('Voltage');
await tab('Table');
await btn('Auto align');
const al = await ev(() => {
  const o = [];
  __app.view.state.doc.descendants((n) => {
    if (n.type.name === 'table_cell') o.push(n.attrs.align);
  });
  return o;
});
ok('auto align', al.slice(0, 3).join() === 'left,decimal,left', al);
const dp = await ev(() => {
  const r = [];
  for (const p of document.querySelectorAll('.tb td:nth-child(2) p')) {
    const t = p.firstChild,
      w = document.createRange(),
      i = t.data.indexOf('.');
    w.setStart(t, i < 0 ? t.length : i);
    w.setEnd(t, i < 0 ? t.length : i);
    r.push(w.getBoundingClientRect().left);
  }
  return Math.max(...r) - Math.min(...r) < 1.5 || r;
});
ok('decimal points line up', dp === true, dp);
for (const l of ['Double lines', 'Row lines', 'Grid', 'Shaded head', 'No lines', 'Three lines']) {
  await (await need(page.locator(`.lk[title="${l}"]`).first())).click();
  if (l === 'Grid' || l === 'Shaded head') {
    await W(30);
    await page.screenshot({ path: path.join(out, `ui-${l.slice(0, 4).trim()}.png`) });
  }
}
await btn('Span two columns');
await W(100);
ok(
  'a wide table spans the page',
  await ev(() => {
    const t = document.querySelector('.tb').getBoundingClientRect(),
      d = document.querySelector('.doc').getBoundingClientRect();
    return t.width > d.width * 0.8;
  }),
);
await same('table');
b = await built();
ok('table builds', /built/.test(b), b);

// figure dragged across
await caret('Target');
await page.keyboard.press('End');
await ev(async () => {
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 200;
  c.getContext('2d').fillRect(0, 0, 600, 200);
  const b = await new Promise((r) => c.toBlob(r));
  const d = new DataTransfer();
  d.items.add(new File([b], 'f.png', { type: 'image/png' }));
  document
    .querySelector('.doc')
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
});
await W(400);
const drag = async (dx) => {
  const p = await page.$('.pic');
  await p.scrollIntoViewIfNeeded();
  await p.hover();
  const g = await (await page.$('.grip')).boundingBox();
  await page.mouse.move(g.x + 5, g.y + 5);
  await page.mouse.down();
  await page.mouse.move(g.x + dx / 2, g.y);
  await page.mouse.move(g.x + dx, g.y);
  await page.mouse.up();
  await W(150);
};
const wide = () =>
  ev(() => {
    let w = null;
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'figure') w = [n.attrs.wide, n.attrs.images[0].width];
    });
    return w;
  });
await drag(90);
let w = await wide();
ok('dragged past the column, a figure spans both', w[0] === true, w);
await drag(-250);
w = await wide();
ok('dragged small, it goes back', w[0] === false, w);
await drag(-40);
w = await wide();
ok('a small drag only resizes', w[0] === false && w[1] < 1, w);

if (process.env.PART === '1') process.exit(failed ? 1 : 0);
// journals
for (const j of ['TPEL', 'TIE', 'TII', 'TIA', 'TTE', 'TMECH', 'TEC']) {
  await fileDo(page, j);
  await W(120);
  await page.keyboard.type(`A ${j} paper`);
  await page.keyboard.press('Enter');
  await page.keyboard.type('A. Author');
  await W(700);
  b = await built();
  const n = await page.textContent('.status');
  ok(`${j} paper builds`, /built/.test(b) && n.includes(`${j}:`), [b, n]);
  if (j === 'TII' || j === 'TEC') await page.screenshot({ path: path.join(out, `ui-${j}.png`) });
  await same(j);
  const d = await ev(async () => {
    const r = await __app.docx();
    let s = '';
    for (const x of r.blob) s += String.fromCharCode(x);
    return btoa(s);
  });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.join(out, `journal-${j}.docx`), Buffer.from(d, 'base64'));
}
ok('no page errors', !errors.filter((e) => !/Compilation failed/.test(e)).length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
