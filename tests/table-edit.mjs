// Tables edited as in Word, in the real window: node tests/table-edit.mjs [out-dir]
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const s = serve();
const { browser, page, errors } = await launch(s.url);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const K = (k) => page.keyboard.press(k),
  type = (t) => page.keyboard.type(t),
  wait = (n) => page.waitForTimeout(n);
const make = (r = 3, c = 3) =>
  page.evaluate(
    async ([r, c]) => {
      const S = __app.schema,
        N = S.nodes;
      await __app.setDoc(
        N.doc.create(null, [
          N.title.create(null, S.text('T')),
          N.authors.create(null, S.text('A')),
          N.thanks.create(null, N.paragraph.create()),
          N.abstract.create(null, S.text('A')),
          N.keywords.create(null, S.text('k')),
          N.heading.create({ level: 1, id: 'sec:1' }, S.text('Intro')),
          N.paragraph.create(null, S.text('Before the table.')),
          N.table_block.create({ id: 'tab:1' }, [
            N.caption.create(null, S.text('Ratings')),
            N.table.create(
              null,
              Array.from({ length: r }, (_, i) =>
                N.table_row.create(
                  null,
                  Array.from({ length: c }, (_, j) =>
                    N[i ? 'table_cell' : 'table_header'].create(
                      { align: j ? 'decimal' : 'left' },
                      N.paragraph.create(null, S.text(`${i}${j}`)),
                    ),
                  ),
                ),
              ),
            ),
          ]),
          N.paragraph.create(null, S.text('After it.')),
          N.bibliography.create(),
        ]),
      );
    },
    [r, c],
  );
const rows = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'table_row') {
        const l = [];
        n.forEach((c) => {
          const t = [];
          c.forEach((p) => t.push(p.textContent));
          l.push(t.join('/'));
        });
        o.push(l.join(',') + (n.attrs.tc ? `#${n.attrs.tc.kind}` : ''));
      }
    });
    return o;
  });
const where = () =>
  page.evaluate(() => {
    const f = __app.view.state.selection.$from;
    return f.depth > 3 ? [f.index(-3 + 0), f.index(-2)].join() + ':' + f.parentOffset : f.parent.type.name;
  });
const box = (r, c) =>
  page.evaluate(
    ([r, c]) => {
      const b = document.querySelector('.doc table').rows[r].cells[c].getBoundingClientRect();
      return { l: b.left, r: b.right, t: b.top, b: b.bottom };
    },
    [r, c],
  );
const end = async (r) => {
  const b = await box(r, 2);
  await page.mouse.move(b.r + 5, (b.t + b.b) / 2);
  await wait(60);
  await page.mouse.click(b.r + 5, (b.t + b.b) / 2);
};

await make();
await end(1);
ok('a click beside the row stands behind it', !!(await page.$('.rowend')));
await K('Enter');
await type('new');
ok(
  'Enter there adds a row and goes into it',
  (await rows()).join('|') === '00,01,02|10,11,12|new,,|20,21,22',
  await rows(),
);
ok('the mark is gone', !(await page.$('.rowend')));
ok(
  'the new row has the alignment of the one above',
  (await page.evaluate(() =>
    [...document.querySelector('.doc table').rows[2].cells].map((c) => c.dataset.align).join(),
  )) === 'left,decimal,decimal',
);
await K('Control+z');
await K('Control+z');
ok('undo', (await rows()).length === 3, await rows());
await make();
let b = await box(2, 2);
await page.mouse.click((b.l + b.r) / 2, (b.t + b.b) / 2);
await K('End');
await K('End');
ok('End twice stands behind the row', !!(await page.$('.rowend')));
await page.screenshot({ path: path.join(process.argv[2] || '.', 'rowend.png') });
await K('Enter');
await K('Enter');
await type('x');
ok(
  'Enter in a cell still makes a line in it',
  (await rows()).join('|') === '00,01,02|10,11,12|20,21,22|/x,,',
  await rows(),
);
await make();
await end(0);
await type('Q');
ok('typing goes into the last cell', (await rows())[0] === '00,01,02Q', await rows());
await end(0);
await K('Backspace');
ok('Backspace deletes nothing there', (await rows())[0] === '00,01,02Q' && !(await page.$('.rowend')), await rows());
await end(1);
await page.click('.doc p:has-text("After it")');
await K('End');
await K('Enter');
ok('elsewhere Enter is Enter', (await rows()).length === 3);
await end(0);
await K('Enter');
ok(
  'below the heading row come ordinary cells',
  (await page.evaluate(() => document.querySelector('.doc table').rows[1].cells[0].tagName)) === 'TD',
);
await make();
b = await box(1, 1);
await page.mouse.click((b.l + b.r) / 2, (b.t + b.b) / 2);
await K('Enter');
await type('two');
ok('Enter inside a cell', (await rows())[1].includes('/'), await rows());
await make();
b = await box(2, 2);
await page.mouse.click((b.l + b.r) / 2, (b.t + b.b) / 2);
await K('Tab');
ok('Tab in the last cell adds a row', (await rows()).length === 4 && (await where()).startsWith('3,0'), [
  await rows(),
  await where(),
]);
// Edges.
await make();
b = await box(0, 0);
await page.mouse.move(b.l - 6, b.b);
await wait(80);
ok('plus between rows', await page.isVisible('.tplus.addRow'));
await page.screenshot({ path: path.join(process.argv[2] || '.', 'plus.png') });
await page.mouse.click(b.l - 6, b.b);
ok('adds a row there', (await rows()).join('|') === '00,01,02|,,|10,11,12|20,21,22', await rows());
b = await box(0, 0);
await page.mouse.move(b.r, b.t - 4);
await wait(80);
ok('plus between columns', await page.isVisible('.tplus.addCol'));
await page.mouse.click(b.r, b.t - 4);
ok('adds a column there', (await rows())[0] === '00,,01,02', await rows());
await make();
b = await box(1, 0);
await page.mouse.move(b.l - 6, (b.t + b.b) / 2);
await wait(80);
await page.mouse.click(b.l - 6, (b.t + b.b) / 2);
await K('Backspace');
ok('row picked at the edge, Backspace deletes it', (await rows()).join('|') === '00,01,02|20,21,22', await rows());
await make();
b = await box(0, 1);
await page.mouse.click((b.l + b.r) / 2, b.t - 4);
await K('Backspace');
ok('column picked at the top, Backspace deletes it', (await rows())[0] === '00,02', await rows());
await make();
b = await box(1, 0);
await page.mouse.click(b.l - 6, (b.t + b.b) / 2);
await K('Delete');
ok('Delete only empties', (await rows())[1] === ',,' && (await rows()).length === 3, await rows());
// Right click with two rows picked.
await make(4);
b = await box(1, 0);
const q = await box(2, 2);
await page.mouse.move(b.l + 8, (b.t + b.b) / 2);
await page.mouse.down();
await page.mouse.move((q.l + q.r) / 2, (q.t + q.b) / 2, { steps: 6 });
await page.mouse.up();
await page.mouse.click((q.l + q.r) / 2, (q.t + q.b) / 2, { button: 'right' });
await page.click('.menu.ctx button:has-text("Insert 2 rows below")');
ok('two rows at once', (await rows()).length === 6 && (await rows())[3] === ',,', await rows());
// Two paragraphs pasted into a caption.
await make();
await page.evaluate(() => {
  const v = __app.view;
  let p = -1;
  v.state.doc.descendants((n, q) => {
    if (n.type.name === 'caption') p = q + n.nodeSize - 1;
  });
  v.dispatch(
    v.state.tr.setSelection(Object.getPrototypeOf(v.state.selection.constructor).near(v.state.doc.resolve(p), -1)),
  );
  v.pasteHTML('<p>first <b>para</b></p><p>second para</p>');
  v.pasteText('third\n\nfourth');
});
ok(
  'paragraphs in a caption keep a space',
  (await page.evaluate(() => __app.view.state.doc.child(7).firstChild.textContent)) ===
    'Ratingsfirst para second parathird fourth',
  await page.evaluate(() => __app.view.state.doc.child(7).firstChild.textContent),
);
await make();
await page.evaluate(() => {
  const v = __app.view;
  let p = -1;
  v.state.doc.descendants((n, q) => {
    if (n.type.name === 'caption') p = q + n.nodeSize - 1;
  });
  v.dispatch(
    v.state.tr.setSelection(Object.getPrototypeOf(v.state.selection.constructor).near(v.state.doc.resolve(p), -1)),
  );
  v.pasteHTML('<p>First line</p><p>Second line</p><ul><li>point</li><li>more</li></ul>');
});
ok(
  'a list in a caption keeps its spaces',
  (await page.evaluate(() => __app.view.state.doc.child(7).firstChild.textContent)) ===
    'RatingsFirst line Second line point more',
  await page.evaluate(() => __app.view.state.doc.child(7).firstChild.textContent),
);
// Tracked.
await make();
await page.click('.top .pill:has-text("Track Changes")');
await wait(200);
const plain = await page.evaluate(() => JSON.stringify(__app.view.state.doc.child(7).toJSON()));
await end(1);
await K('Enter');
await type('new');
ok('a new row is a tracked insertion', (await rows())[2] === 'new,,#ins', await rows());
await end(0);
await K('Enter');
await page.click('.tab:has-text("Review")');
await page.click('button[aria-label="Reject all"]');
await page.click('dialog .primary');
await wait(300);
ok(
  'Reject all takes the rows away',
  (await page.evaluate(() => JSON.stringify(__app.view.state.doc.child(7).toJSON()))) === plain,
  await rows(),
);
await end(1);
await K('Enter');
await type('5');
await wait(600);
await built(page);
ok('PDF builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
