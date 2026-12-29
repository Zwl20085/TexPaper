// Dragging, figures with several pictures, and mixed cut and paste, with a real mouse: node tests/drag.mjs [out-dir] [regex]
import path from 'node:path';
import { serve, launch } from './e2e.mjs';
const s = serve(),
  out = process.argv[2] || '.',
  want = new RegExp(process.argv[3] ?? '.');
const { browser, page, errors } = await launch(s.url);
page.setDefaultTimeout(5000);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
await page
  .context()
  .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: s.url })
  .catch(() => {});
await page.setViewportSize({ width: 1500, height: 1500 });
const wait = (t = 120) => page.waitForTimeout(t),
  K = async (...k) => {
    for (const x of k) await page.keyboard.press(x);
    await wait(60);
  };
const make = (pics = 1) =>
  page
    .evaluate(async (pics) => {
      const S = __app.schema,
        N = S.nodes,
        t = (x) => S.text(x),
        P = (...x) =>
          N.paragraph.create(
            null,
            x.map((y) => (typeof y === 'string' ? t(y) : y)),
          ),
        v = __app.view,
        R = (target, sub = '') => N.crossref.create({ target, sub });
      const im = [];
      for (let i = 0; i < pics; i++) {
        const c = document.createElement('canvas');
        c.width = 300 + 60 * i;
        c.height = 150;
        const g = c.getContext('2d');
        g.fillStyle = `hsl(${i * 70} 60% 70%)`;
        g.fillRect(0, 0, c.width, 150);
        g.fillStyle = '#000';
        g.font = '60px sans-serif';
        g.fillText(String(i + 1), 130, 95);
        im.push({
          asset: await __app.assets.add(await new Promise((r) => c.toBlob(r)), `p${i + 1}.png`),
          width: pics > 1 ? 0.48 : 0.6,
          sub: pics > 1 ? `P${i + 1}` : '',
        });
      }
      const cell = (x, h) => N[h ? 'table_header' : 'table_cell'].create(null, P(x));
      const k = [];
      v.state.doc.forEach((n, _p, i) => {
        if (i < 5) k.push(i ? n : N.title.create(null, t('Heading of all')));
      });
      k.push(
        P('Alpha beta gamma delta.'),
        P('One two three four.'),
        N.figure.create({ id: 'fig:a', images: im }, N.caption.create(null, t('Pic caption'))),
        P(
          'Refs ',
          R('fig:a'),
          ' and ',
          R('fig:a', pics > 1 ? 'b' : ''),
          ' and ',
          R('eq:a'),
          ' and ',
          R('tab:a'),
          ' and ',
          N.citation.create({ ids: ['one'] }),
          ' end.',
        ),
        N.equation.create({ latex: 'a=b', id: 'eq:a' }),
        P('After equation words.'),
        N.table_block.create({ id: 'tab:a' }, [
          N.caption.create(null, t('Tabcap')),
          N.table.create(null, [
            N.table_row.create(null, [cell('head1', 1), cell('head2', 1)]),
            N.table_row.create(null, [cell('cellX'), cell('cellY')]),
          ]),
        ]),
        N.bullet_list.create(
          null,
          ['item1', 'item2', 'item3'].map((x) => N.list_item.create(null, P(x))),
        ),
        P('Last words in paper.'),
        N.bibliography.create(null, [
          N.bibitem.create({ id: 'one' }, t('First source, 2001.')),
          N.bibitem.create({ id: 'two' }, t('Second source, 2002.')),
        ]),
      );
      await __app.setDoc(N.doc.create({ journal: 'IEEE TRANSACTIONS ON POWER ELECTRONICS', issue: 'VOL. 1' }, k));
    }, pics)
    .then(() => wait(200));
const shape = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.forEach((n, _p, i) => {
      if (i < 5) return;
      const t =
        { paragraph: 'p', figure: 'F', table_block: 'T', equation: 'E', bullet_list: 'L', bibliography: 'B' }[
          n.type.name
        ] ?? n.type.name;
      const f = (x) =>
        x.isTextblock
          ? x.textBetween(
              0,
              x.content.size,
              '',
              (l) =>
                ({ crossref: `<${l.attrs.target}${l.attrs.sub}>`, citation: `<${l.attrs.ids}>` })[l.type.name] ?? '',
            )
          : x.children.map(f).join('/');
      o.push(
        `${t}${n.attrs.tc ? '{' + n.attrs.tc.kind + '}' : ''}:${n.type.name === 'figure' && n.attrs.images.length !== 1 ? n.attrs.images.map((i) => i.sub).join('') + ':' : ''}${f(n)}`,
      );
    });
    return o;
  });
const FIG = 'F:Pic caption',
  REF = 'p:Refs <fig:a> and <fig:a> and <eq:a> and <tab:a> and <one> end.',
  TAB = 'T:Tabcap/head1/head2/cellX/cellY',
  LIST = 'L:item1/item2/item3',
  BIB = 'B:First source, 2001./Second source, 2002.';
const BASE = [
  'p:Alpha beta gamma delta.',
  'p:One two three four.',
  FIG,
  REF,
  'E:',
  'p:After equation words.',
  TAB,
  LIST,
  'p:Last words in paper.',
  BIB,
];
const find = (t, off = 0) =>
  page.evaluate(
    ([t, off]) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, q) => {
        if (p < 0 && n.isTextblock && n.textContent.includes(t))
          n.forEach((c, o) => {
            if (p < 0 && c.isText && c.text.includes(t)) p = q + 1 + o + c.text.indexOf(t) + off;
          });
      });
      const c = v.coordsAtPos(p);
      return { x: c.left, y: (c.top + c.bottom) / 2, p };
    },
    [t, off],
  );
const select = async (a, ao, b, bo) => {
  const x = (await find(a, ao)).p,
    y = (await find(b, bo)).p;
  await page.evaluate(
    ([x, y]) => {
      const v = __app.view,
        S = Object.getPrototypeOf(v.state.selection.constructor);
      v.focus();
      v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: x, head: y })));
    },
    [x, y],
  );
  await wait(60);
};
const drag = async (a, b, key) => {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 8, a.y + 3, { steps: 3 });
  await page.mouse.move(b.x - 5, b.y, { steps: 6 });
  if (key) await page.keyboard.down(key);
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await wait(60);
  if (drag.shot) {
    await page.screenshot({ path: path.join(out, drag.shot) });
    drag.shot = '';
  }
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
  await wait();
};
const box = async (q, n = 0, fx = 0.5, fy = 0.5) => {
  const b = await page.locator(q).nth(n).boundingBox();
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
};
const without = (...x) => BASE.filter((b) => !x.includes(b)),
  put = (l, x, after) => {
    const o = [...l];
    o.splice(after ? o.indexOf(after) + 1 : 0, 0, x);
    return o;
  },
  eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Runs one change, compares, then undoes it, and does it again with Track Changes: rejecting gives the old paper, accepting the new one. */
const change = async (name, act, to, pics = 1, tracked = true, from = BASE) => {
  if (!want.test(name)) return;
  await make(pics);
  await act();
  let now = await shape();
  ok(name, eq(now, to), now);
  await K('Control+z');
  now = await shape();
  ok(`${name}: undo`, eq(now, from), now);
  if (!tracked) return;
  for (const [what, a, b] of [
    ['Reject', from, 'reject'],
    ['Accept', to, 'accept'],
  ]) {
    await make(pics);
    await K('Control+Alt+t');
    await act();
    await page.click('.tab:has-text("Review")');
    await page.click(`button[aria-label="${what} all"]`);
    await wait();
    const d = page.locator('dialog[open] .primary');
    if (await d.count()) await d.click();
    await wait();
    now = await shape();
    ok(`${name}: tracked, ${b} all`, eq(now, a), now);
    await K('Control+Alt+t');
  }
};
const A = BASE[0],
  O = BASE[1],
  AFTER = BASE[5],
  LAST = BASE[8],
  ref = (a, b) => b.replace(a, '');
const sw = (l, a, b) => l.map((x) => (x === a ? b : x));
await change(
  'word in a paragraph',
  async () => {
    await select('beta', 0, 'beta', 4);
    await drag(await find('beta', 2), await find('delta'));
  },
  sw(BASE, A, 'p:Alpha gamma beta delta.'),
);
await change(
  'word before a full stop',
  async () => {
    await select('beta', 0, 'beta', 4);
    await drag(await find('beta', 2), await find('four', 4));
  },
  sw(sw(BASE, A, 'p:Alpha gamma delta.'), O, 'p:One two three four beta.'),
);
await change(
  'word with its space',
  async () => {
    await select('beta', 0, 'beta', 5);
    await drag(await find('beta', 2), await find('four', 4));
  },
  sw(sw(BASE, A, 'p:Alpha gamma delta.'), O, 'p:One two three four beta.'),
);
await change(
  'first word',
  async () => {
    await select('Alpha', 0, 'Alpha', 5);
    await drag(await find('Alpha', 2), await find('two'));
  },
  sw(sw(BASE, A, 'p:beta gamma delta.'), O, 'p:One Alpha two three four.'),
);
await change(
  'part of a word',
  async () => {
    await select('gamma', 0, 'gamma', 2);
    await drag(await find('gamma', 1), await find('two', 1));
  },
  sw(sw(BASE, A, 'p:Alpha beta mma delta.'), O, 'p:One tgawo three four.'),
);
await change(
  'Ctrl copies a word',
  async () => {
    await select('beta', 0, 'beta', 4);
    await drag(await find('beta', 2), await find('delta'), 'Control');
  },
  sw(BASE, A, 'p:Alpha beta gamma beta delta.'),
);
await change(
  'a whole paragraph',
  async () => {
    await select('Alpha', 0, 'delta.', 6);
    await drag(await find('beta', 2), await find('After'));
  },
  put(without(A), A, 'E:'),
);
await change(
  'paragraphs with a figure',
  async () => {
    await select('Alpha', 0, 'end.', 4);
    await drag(await find('beta', 2), await find('Last'));
  },
  ['E:', AFTER, TAB, LIST, A, O, FIG, REF, LAST, BIB],
);
await change(
  'a list item',
  async () => {
    await select('item3', 0, 'item3', 5);
    await drag(await find('item3', 2), await find('item1'));
  },
  sw(BASE, LIST, 'L:item3/item1/item2'),
);
await change(
  'a list item out of the list',
  async () => {
    await select('item2', 0, 'item2', 5);
    await drag(await find('item2', 2), await find('Alpha'));
  },
  ['L:item2', ...sw(BASE, LIST, 'L:item1/item3')],
);
await change(
  'a whole paragraph into a caption',
  async () => {
    await select('One', 0, 'four.', 5);
    await drag(await find('two', 2), await find('Pic caption', 11));
  },
  sw(without(O), FIG, 'F:Pic caption One two three four.'),
);
await change('a figure', async () => drag(await box('.fig img'), await find('After', 3)), put(without(FIG), FIG, 'E:'));
await change(
  'a figure over a table',
  async () => drag(await box('.fig img'), await find('cellY')),
  put(without(FIG), FIG, TAB),
);
await change('a figure over the title', async () => drag(await box('.fig img'), await find('Heading of all')), [
  FIG,
  ...without(FIG),
]);
await change(
  'a figure over the references',
  async () => drag(await box('.fig img'), await find('Second source', 3)),
  put(without(FIG), FIG, LAST),
);
await change(
  'Ctrl copies a figure',
  async () => drag(await box('.fig img'), await find('After', 3), 'Control'),
  put(BASE, FIG, 'E:'),
);
await change(
  'a table by its handle',
  async () => {
    const t = await box('.tb table');
    await page.mouse.move(t.x, t.y);
    await wait();
    await drag(await box('.tmove'), await find('One'));
  },
  put(without(TAB), TAB, A),
);
await change(
  'an equation',
  async () => {
    await drag(await box('.eq'), await find('One', 1));
  },
  put(without('E:'), 'E:', A),
);
await change(
  'a reference',
  async () => {
    await select('Second source', 0, '2002.', 5);
    await drag(await find('Second', 2), await find('Last', 2));
  },
  BASE,
  1,
  false,
);

// Several pictures.
const M = (l) => BASE.map((x) => (x === FIG ? `F:${l}:Pic caption` : x === REF ? x : x)),
  withRef = (l, sub) => M(l).map((x) => (x === REF ? x.replace('and <fig:a>', `and <fig:a${sub}>`) : x)),
  M4 = withRef('P1P2P3P4', 'b');
await change(
  'pictures change places',
  async () => drag(await box('.pic', 0), await box('.pic', 3, 0.9)),
  withRef('P2P3P4P1', 'a'),
  4,
  false,
  M4,
);
await change(
  'Delete takes the clicked picture',
  async () => {
    await page.click('.pic >> nth=2');
    await wait();
    await K('Delete');
  },
  withRef('P1P2P4', 'b'),
  4,
  false,
  M4,
);
if (want.test('picture')) {
  await make(4);
  await page.click('.pic >> nth=1');
  await wait();
  await page.screenshot({ path: path.join(out, 'picked.png'), clip: { x: 80, y: 540, width: 380, height: 260 } });
  await K('Control+x');
  await select('After', 0, 'After', 0);
  await K('Control+v');
  const n = await shape();
  ok(
    'a clicked picture is cut and pasted as a figure',
    n.includes('F:P1P3P4:Pic caption') && n.some((x) => /^F:P2$/.test(x)),
    n,
  );
}
await change(
  'Shift and an arrow move the clicked picture',
  async () => {
    await page.click('.pic >> nth=1');
    await wait();
    await K('Shift+ArrowLeft');
  },
  withRef('P2P1P3P4', 'a'),
  4,
  false,
  M4,
);
if (want.test('arrange')) {
  await make(4);
  await page.click('.pic >> nth=0');
  await page.click('.tab:has-text("Figure")');
  const rows = () =>
    page.evaluate(() => {
      const y = [];
      for (const p of document.querySelectorAll('.pic img')) {
        const b = Math.round(p.getBoundingClientRect().bottom / 8);
        const l = y.at(-1);
        if (l && Math.abs(l[0] - b) < 2) l[1]++;
        else y.push([b, 1]);
      }
      return y.map((x) => x[1]).join();
    });
  for (const [l, r] of [
    ['Stacked', '1,1,1,1'],
    ['One row', '4'],
    ['2 per row', '2,2'],
    ['3 per row', '3,1'],
    ['First on top', '1,3'],
  ]) {
    await page.click(`.pane:not([hidden]) button[aria-label="${l}"]`);
    await wait();
    ok(`arrange: ${l}`, (await rows()) === r, await rows());
    ok(
      `arrange: ${l} is marked`,
      (await page.getAttribute(`.pane:not([hidden]) button[aria-label="${l}"]`, 'aria-pressed')) === 'true',
    );
  }
  await page.click('.pane:not([hidden]) button[aria-label="2 per row"]');
  await page.click('.pane:not([hidden]) button[aria-label="Equal heights"]');
  await wait();
  const hs = await page.$$eval('.pic img', (e) => e.map((x) => Math.round(x.getBoundingClientRect().height)));
  ok('arrange: equal heights', Math.abs(hs[0] - hs[1]) < 2 && Math.abs(hs[2] - hs[3]) < 2, hs);
  await page.screenshot({ path: path.join(out, 'arrange.png') });
  await page.click('.pic >> nth=1', { button: 'right' });
  await wait();
  await page.screenshot({ path: path.join(out, 'arrange-menu.png') });
  await page.click('.ctx button[aria-label="Make it a figure of its own"]');
  await wait();
  let n = await shape();
  ok(
    'a picture becomes a figure',
    n.includes('F:P1P3P4:Pic caption') &&
      n.includes('F:P2') &&
      /and <fig:(?!a>)[^>]+> and <eq/.test(n.find((x) => /Refs/.test(x))),
    n,
  );
  await page.click('.pic >> nth=0', { button: 'right' });
  await wait();
  await page.click('.ctx button:has-text("Join with the next figure")');
  await wait();
  n = await shape();
  ok('and joins again', n.includes('F:P1P3P4P2:Pic caption') && n.find((x) => /Refs/.test(x)).includes('<fig:ad>'), n);
}
// Cut and paste.
if (want.test('paste')) {
  await make();
  await select('One', 0, 'item1', 5);
  await K('Control+x');
  await select('Last', 0, 'Last', 0);
  await K('Control+v');
  let n = await shape();
  const all = n.join('|');
  ok(
    'paste: a long passage',
    ['One two three four.', FIG, REF, 'E:', AFTER, 'Tabcap/head1/head2/cellX/cellY'].every((x) => all.includes(x)) &&
      !/-mv|undefined/.test(all),
    n,
  );
  await make();
  await page.locator('.doc p', { hasText: 'One two' }).click({ clickCount: 3 });
  await wait();
  await K('Control+x');
  ok('paste: three clicks take the paragraph', eq(await shape(), without(O)), await shape());
  await select('After', 0, 'After', 0);
  await K('Control+v');
  ok('paste: and it stays a paragraph', eq(await shape(), put(without(O), O, 'E:')), await shape());
  await make();
  await page.locator('.doc .bibitem').first().click();
  await wait();
  await K('Escape');
  await K('Home', 'Shift+End');
  await wait();
  await K('Control+x');
  await wait();
  await K('Control+v');
  n = await shape();
  ok(
    'paste: a reference keeps its key',
    n.at(-1) === BIB && (await page.evaluate(() => __app.view.state.doc.lastChild.firstChild.attrs.id)) === 'one',
    n,
  );
  await make();
  await page.locator('.doc .bibitem').first().click();
  await K('Escape');
  await K('Home', 'Enter', 'ArrowUp');
  await page.keyboard.type('New.');
  await wait();
  const b = await page.evaluate(() =>
    __app.view.state.doc.lastChild.children.map((x) => x.attrs.id.slice(0, 3) + x.textContent.slice(0, 5)),
  );
  ok('paste: Enter above a reference', b[1] === 'oneFirst' && /New\.$/.test(b[0]), b);
  for (const [w, t, o] of [
    ['a caption', 'Pic caption', FIG],
    ['a cell', 'cellY', TAB],
  ]) {
    await make();
    await select('One', 0, 'delta', 0);
    await select('After', 0, 'item1', 5);
    await K('Control+c');
    await select(t, 2, t, 2);
    await K('Control+v');
    n = await shape();
    ok(
      `paste: blocks into ${w} leave it whole`,
      n.includes(o) && n.filter((x) => x.startsWith('T:Tabcap')).length === 2,
      n,
    );
  }
  await make();
  await select('Refs', 0, 'end.', 4);
  await K('Control+c');
  await page.evaluate(async () => {
    const N = __app.schema.nodes,
      d = __app.view.state.doc,
      k = [];
    d.forEach((n, _p, i) => {
      if (i < 5) k.push(n);
    });
    await __app.setDoc(
      N.doc.create(d.attrs, [
        ...k,
        N.paragraph.create(null, __app.schema.text('Other')),
        N.bibliography.create(null, [N.bibitem.create({ id: 'one' }, __app.schema.text('Something else.'))]),
      ]),
    );
  });
  await select('Other', 5, 'Other', 5);
  await K('Control+v');
  n = await shape();
  const refs = await page.evaluate(() =>
    __app.view.state.doc.lastChild.children.map((x) => x.attrs.id + '=' + x.textContent),
  );
  const id = refs.find((x) => /First source/.test(x))?.split('=')[0];
  ok('paste: references come along to another paper', id && id !== 'one' && n[0].includes(`<${id}>`), [n, refs]);
  await K('Control+z');
  ok('paste: and one undo takes both back', eq(await shape(), ['p:Other', 'B:Something else.']), await shape());
}
// Nothing may get lost, whatever was selected and wherever it goes.
if (want.test('all')) {
  const json = () => page.evaluate(() => JSON.stringify(__app.view.state.doc.toJSON())),
    kinds = () => page.evaluate(() => __app.view.state.doc.children.map((n) => n.type.name + ':' + n.textContent)),
    empty = () =>
      page.evaluate(async () => {
        const N = __app.schema.nodes,
          d = __app.view.state.doc;
        await __app.setDoc(
          N.doc.create(d.attrs, [
            ...['title', 'authors'].map((k) => N[k].create()),
            N.thanks.create(null, N.paragraph.create()),
            N.abstract.create(),
            N.keywords.create(),
            N.paragraph.create(),
            N.bibliography.create(null, N.bibitem.create({ id: 'e' })),
          ]),
        );
        __app.view.focus();
      });
  await make();
  let was = await json();
  const full = await kinds();
  await page.locator('.doc p', { hasText: 'Last' }).click();
  await K('Control+a', 'Control+x');
  ok(
    'all: cut leaves an empty paper',
    (await kinds()).every((x) => x.endsWith(':')),
    await kinds(),
  );
  await K('Control+v');
  ok('all: and pasted it is the same', (await json()) === was, await kinds());
  await K('Control+z', 'Control+z');
  ok('all: undone', (await json()) === was, await kinds());
  await K('Control+a', 'Control+c');
  await empty();
  await page.locator('.doc p').last().click();
  await K('Control+v');
  ok('all: into an empty paper', eq(await kinds(), full), await kinds());
  for (const [a, b] of [
    ['cellX', 'Last'],
    ['Alpha', 'cellX'],
    ['Pic caption', 'Second source'],
    ['Heading', 'One two'],
  ]) {
    await make();
    was = await json();
    await select(a, 2, b, 3);
    await K('Control+x');
    await K('Control+v');
    ok(`all: ${a} to ${b}, cut and pasted`, (await json()) === was, await kinds());
  }
  for (const w of ['Heading', 'Pic caption', 'cellY', 'Second source']) {
    await make();
    await select('Refs', 0, 'After', 5);
    const n0 = (await kinds()).join('');
    await K('Control+c');
    await select(w, 3, w, 3);
    await K('Control+v');
    const n = await shape();
    ok(
      `all: text and an equation into ${w}`,
      n.filter((x) => x === 'E:').length === 2 && (await kinds()).join('').length > n0.length + 5,
      n,
    );
  }
}
// References that move while changes are tracked.
if (want.test('tracked refs'))
  for (const how of ['Reject', 'Accept']) {
    await make();
    const refs = () =>
        page.evaluate(() =>
          __app.view.state.doc.children
            .find((n) => n.type.name === 'bibliography')
            .children.map((n) => n.attrs.id + ':' + n.textContent),
        ),
      was = await refs();
    await page.click('.top .pill:has-text("Track Changes")');
    await select('First source', 0, 'First source', 0);
    await K('Home', 'Shift+End', 'Control+x');
    ok(`tracked refs: the cut is recorded (${how})`, (await refs()).join() === was.join(), await refs());
    await select('Second source', 0, 'Second source', 0);
    await K('End', 'Control+v');
    await page.click('.tab:has-text("Review")');
    await page.click(`button[aria-label="${how} all"]`);
    await wait();
    const d = page.locator('dialog .primary');
    if (await d.count()) await d.click();
    await wait();
    ok(`tracked refs: ${how} all`, (await refs()).slice().sort().join() === was.slice().sort().join(), await refs());
    await page.click('.top .pill:has-text("Track Changes")');
  }
// What other programs find on the clipboard is passed over when it comes back.
if (want.test('outside')) {
  await make(4);
  const was = await shape();
  await page.locator('.doc p', { hasText: 'Last' }).click();
  await K('Control+a', 'Control+c');
  const c = await page.evaluate(async () => {
    const i = (await navigator.clipboard.read())[0];
    return [await (await i.getType('text/html')).text(), await (await i.getType('text/plain')).text()];
  });
  ok(
    'outside: pictures, equations and numbers for Word',
    (c[0].match(/<img /g) ?? []).length === 4 &&
      /<math/.test(c[0]) &&
      /Fig\. 1\./.test(c[1]) &&
      /head1\thead2/.test(c[1]),
    c[1],
  );
  await K('Control+v');
  ok('outside: and back again it is the same', eq(await shape(), was), await shape());
}
// Replace all.
if (want.test('replace')) {
  await make();
  await page.evaluate(() => {
    const v = __app.view,
      S = __app.schema,
      at = (() => {
        let a = 0;
        v.state.doc.descendants((n, q) => {
          if (n.isTextblock && n.textContent.startsWith('Alpha')) a = q + 1;
        });
        return a;
      })();
    v.dispatch(
      v.state.tr.insert(at, [
        S.nodes.footnote.create({ text: 'alpha note' }),
        S.text('alpha', [S.marks.del.create({ author: 'A', date: '' })]),
        S.text(' x '),
      ]),
    );
  });
  await K('Control+h');
  await page.fill('input[aria-label="Find"]', 'alpha');
  await page.fill('input[aria-label="Replace with"]', 'omega');
  await page.click('button:text-is("Replace all")');
  await wait();
  const t = await page.evaluate(() => {
    let o = '';
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'footnote') o += `[${n.attrs.text}]`;
      if (n.isText) o += n.text;
    });
    return o;
  });
  ok('replace: footnotes too, deleted text not, capitals kept', t.includes('[omega note]alpha x Omega beta'), t);
  await K('Escape');
}
await page.waitForTimeout(1200);
await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent));
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
