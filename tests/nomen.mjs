// The nomenclature in the real window: node tests/nomen.mjs [out-dir]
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
  wait = (n) => page.waitForTimeout(n),
  shot = (n) => page.screenshot({ path: path.join(process.argv[2] || '.', `${n}.png`) });
const make = (extra = '') =>
  page.evaluate(async (extra) => {
    const S = __app.schema,
      N = S.nodes;
    const table = extra
      ? [
          N.table_block.create({ id: 'tab:1' }, [
            N.caption.create(null, S.text('Ratings')),
            N.table.create(
              null,
              [
                ['Symbol', 'Meaning', 'Unit'],
                ['V_dc', 'DC-link voltage', 'V'],
                ['R', 'Load', 'Ω'],
              ].map((r, i) =>
                N.table_row.create(
                  null,
                  r.map((c) => N[i ? 'table_cell' : 'table_header'].create(null, N.paragraph.create(null, S.text(c)))),
                ),
              ),
            ),
          ]),
        ]
      : [];
    await __app.setDoc(
      N.doc.create(null, [
        N.title.create(null, S.text('T')),
        N.authors.create(null, S.text('A')),
        N.thanks.create(null, N.paragraph.create()),
        N.abstract.create(null, S.text('A')),
        N.keywords.create(null, S.text('k')),
        N.heading.create({ level: 1, id: 'sec:1' }, S.text('Intro')),
        N.paragraph.create(null, S.text('First paragraph.')),
        ...table,
        N.paragraph.create(null, S.text('Second paragraph.')),
        N.bibliography.create(),
      ]),
    );
  }, extra);
// Rows of every list; a group is in brackets, a sub is _, slanted is /.
const rows = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'nomenclature') {
        n.child(0).forEach((r) => {
          const l = r.children.map((c) =>
            c.children
              .map((p) =>
                p.children
                  .map((t) =>
                    t.isText
                      ? (t.marks.some((m) => m.type.name === 'sub') ? '↓' : '') +
                        (t.marks.some((m) => m.type.name === 'em') ? '/' : '') +
                        t.text
                      : `<${t.type.name}>`,
                  )
                  .join(''),
              )
              .join('¶'),
          );
          o.push((r.childCount === 1 ? `[${l[0]}]` : l.join('=')) + (r.attrs.tc ? `#${r.attrs.tc.kind}` : ''));
        });
        return false;
      }
    });
    return o;
  });
const tops = () =>
  page.evaluate(() =>
    __app.view.state.doc.children
      .map((n) => n.type.name)
      .slice(5)
      .join(),
  );
const put = (t, back = false) =>
  page.evaluate(
    ([t, back]) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, q) => {
        if (p < 0 && n.isTextblock && n.textContent.includes(t)) p = back ? q + 1 : q + n.nodeSize - 1;
      });
      v.dispatch(
        v.state.tr.setSelection(
          Object.getPrototypeOf(v.state.selection.constructor).near(v.state.doc.resolve(p), back ? 1 : -1),
        ),
      );
      v.focus();
    },
    [t, back],
  );
const range = (a, b) =>
  page.evaluate(
    ([a, b]) => {
      const v = __app.view;
      let p = -1,
        q = -1;
      v.state.doc.descendants((n, x) => {
        if (n.isTextblock) {
          if (p < 0 && n.textContent.includes(a)) p = x + 1;
          if (n.textContent.includes(b)) q = x + n.nodeSize - 1;
        }
      });
      const S = [...[v.state.selection.constructor, Object.getPrototypeOf(v.state.selection.constructor)]];
      const T = S.find((s) => s.name && s.between) ?? S[1];
      v.dispatch(v.state.tr.setSelection(T.between(v.state.doc.resolve(p), v.state.doc.resolve(q))));
      v.focus();
    },
    [a, b],
  );
const paste = (html) =>
  page.evaluate((html) => {
    const v = __app.view,
      t = new DataTransfer();
    t.setData('text/html', html);
    v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
  }, html);
const add = async () => {
  await page.click('.tab:has-text("Insert")');
  await page.click('.pane:not([hidden]) button[aria-label="Nomenclature"]');
  await wait(80);
};
const fill = async () => {
  await make();
  await put('Second');
  await add();
  await type('V_dc');
  await K('Enter');
  await type('DC-link voltage');
  await K('Enter');
  await type('\\theta_r');
  await K('Tab');
  await type('Rotor angle');
  await K('Enter');
  await type('R');
  await K('Enter');
  await type('Load');
};
try {
  await make();
  await put('Second');
  await add();
  ok(
    'heading and list before the first section',
    (await tops()).startsWith('heading,nomenclature,heading'),
    await tops(),
  );
  await shot('nomen-empty');
  await fill();
  ok('typing', (await rows()).join('|') === '/V↓dc=DC-link voltage|θ↓r=Rotor angle|/R=Load', await rows());
  await shot('nomen-typed');
  await K('Enter');
  await K('Enter');
  ok(
    'Enter in an empty last row leaves',
    (await rows()).length === 3 && (await page.evaluate(() => __app.view.state.selection.$from.depth)) === 1,
    await rows(),
  );
  await K('Control+z');
  await K('Control+z');
  ok('undo comes back', (await rows()).length >= 3, await rows());
  await fill();
  await add();
  ok('a second press goes to the list', (await tops()).match(/nomenclature/g).length === 1, await tops());
  await put('Rotor');
  ok('the tab is there', await page.isVisible('.tab.ctx:has-text("Nomenclature")'));
  await page.click('.tab.ctx:has-text("Nomenclature")');
  await wait(60);
  await shot('nomen-tab');
  await page.click('.pane:not([hidden]) button[aria-label="Group heading"]');
  await type('Angles');
  await wait(60);
  ok(
    'group heading',
    (await rows()).some((r) => r === '[Angles]'),
    await rows(),
  );
  await put('Load');
  await page.click('.pane:not([hidden]) button[aria-label="Add symbol"]');
  await type('L_s');
  await K('Tab');
  await type('Inductance');
  ok('add symbol', (await rows()).at(-1) === '/L↓s=Inductance', await rows());
  await page.click('.pane:not([hidden]) button[aria-label="Delete row"]');
  ok('delete row', !(await rows()).some((r) => /Induct/.test(r)), await rows());
  await page.locator('.doc .nom td:has-text("Load")').click({ button: 'right' });
  await wait(80);
  await shot('nomen-menu');
  await K('Escape');
  // Pasting.
  await fill();
  await put('Load');
  await K('Enter');
  await paste(
    '<table><tr><td>C</td><td>Capacitance</td><td>F</td></tr><tr><td>P</td><td>Power</td><td>W</td></tr></table>',
  );
  await wait(60);
  ok(
    'cells from Excel become rows',
    (await rows()).slice(2).join('|') === '/R=Load|/C=Capacitance, F|/P=Power, W',
    await rows(),
  );
  await shot('nomen-excel');
  await fill();
  await put('Load');
  await paste('<h2>Head</h2><p>para</p><ul><li>one</li><li>two</li></ul><table><tr><td>a</td><td>b</td></tr></table>');
  await wait(60);
  {
    const r = await rows();
    ok(
      'mixed text in a meaning loses nothing',
      r.length === 3 && ['Load', 'Head', 'para', 'one', 'two', 'a', 'b'].every((w) => r[2].includes(w)),
      r,
    );
  }
  await fill();
  await put('DC-link');
  await paste(
    '<table><tr><td>Symbol</td><td>Meaning</td><td>Unit</td></tr><tr><td>f_s</td><td>Switching frequency</td><td>kHz</td></tr></table>',
  );
  await wait(60);
  ok(
    'pasted rows go below, nothing is overwritten',
    (await rows()).join('|') === '/V↓dc=DC-link voltage|/f↓s=Switching frequency (kHz)|θ↓r=Rotor angle|/R=Load',
    await rows(),
  );
  await page.evaluate(() => __app.view.state.doc.check());
  ok('still a good document', true);
  // Cut and paste the whole list with the text around it.
  await fill();
  await wait(700);
  const whole = await rows();
  await range('First', 'Second');
  await range('Nomenclature', 'Intro');
  await K('Control+x');
  await wait(700);
  const gone = await tops();
  await put('Second');
  await K('Enter');
  await wait(700);
  await K('Control+v');
  await wait(150);
  ok('cut and paste keeps the list', JSON.stringify(await rows()) === JSON.stringify(whole), [
    gone,
    await tops(),
    await rows(),
  ]);
  await K('Control+z');
  await wait(50);
  await K('Control+z');
  await wait(50);
  await K('Control+z');
  await wait(50);
  ok('undo restores', JSON.stringify(await rows()) === JSON.stringify(whole), [await tops(), await rows()]);
  // Rows taken with the mouse, cut and pasted at once.
  for (const [a, b] of [
    ['DC-link', 'Rotor'],
    ['Rotor', 'Load'],
  ])
    for (const copy of [false, true]) {
      await fill();
      await wait(600);
      const was = await rows();
      const c1 = await page.locator('.doc .nom tr', { hasText: a }).locator('td').first().boundingBox(),
        c2 = await page.locator('.doc .nom tr', { hasText: b }).locator('td').last().boundingBox();
      await page.mouse.move(c1.x + 4, c1.y + 8);
      await page.mouse.down();
      await page.mouse.move(c2.x + 50, c2.y + 8, { steps: 8 });
      await page.mouse.up();
      await K(copy ? 'Control+c' : 'Control+x');
      await wait(80);
      if (copy) await put('Load');
      const mid = await rows();
      await K('Control+v');
      await wait(100);
      const now = await rows(),
        i = was.findIndex((r) => r.includes(a)),
        two = was.slice(i, i + 2);
      ok(
        `${copy ? 'copy' : 'cut'} rows from ${a} on, paste`,
        copy
          ? now.join('|') === [...was, ...two].join('|')
          : now
              .filter((r) => r !== '=')
              .sort()
              .join('|') === [...was].sort().join('|'),
        [mid, now],
      );
    }
  // From the middle of the list to the text after it.
  await fill();
  await wait(700);
  await range('Rotor', 'First');
  await K('Backspace');
  await wait(60);
  await page.evaluate(() => __app.view.state.doc.check());
  ok('deleting from the middle on', (await rows()).length === 2, await rows());
  await K('Control+z');
  await wait(60);
  ok('undo', (await rows()).length === 3, await rows());
  // Drag the list's heading text into the list, and a paragraph's word into it.
  await fill();
  await page.dblclick('.doc p:has-text("First paragraph")', { position: { x: 40, y: 8 } });
  await wait(100);
  const w = await page.evaluate(() => {
    const v = __app.view,
      s = v.state.selection;
    const c = v.coordsAtPos(s.from + 2);
    return { x: c.left, y: (c.top + c.bottom) / 2, t: v.state.doc.textBetween(s.from, s.to) };
  });
  const d = await page.locator('.doc .nom td:has-text("Load")').boundingBox();
  await page.mouse.move(w.x, w.y);
  await page.mouse.down();
  await page.mouse.move(w.x + 5, w.y - 5, { steps: 3 });
  await page.mouse.move(d.x + 34, d.y + d.height / 2, { steps: 8 });
  await page.mouse.up();
  await wait(150);
  ok(
    'a word dragged into a meaning',
    (await rows())[2].includes(w.t.trim()) &&
      !(await page.evaluate((t) => {
        let f = false;
        __app.view.state.doc.forEach((n) => {
          if (n.type.name === 'paragraph' && n.textContent.includes(t)) f = true;
        });
        return f && t.trim() === 'First';
      }, w.t)),
    [w.t, await rows()],
  );
  await page.evaluate(() => __app.view.state.doc.check());
  // Ordinary cells stay ordinary.
  await make('table');
  await range('V_dc', 'Load');
  await K('Control+c');
  await put('Second');
  await K('Enter');
  await K('Control+v');
  await wait(80);
  ok('copied table cells never turn into a list', !(await tops()).includes('nomenclature'), await tops());
  await make('table');
  await page.locator('.doc td:has-text("DC-link")').click({ button: 'right' });
  await page.click('.menu.ctx button:has-text("Turn into nomenclature")');
  await wait(100);
  ok(
    'table becomes a list',
    /^\/V↓dc=DC-link voltage/.test((await rows())[0]) && (await rows()).length === 2,
    await rows(),
  );
  // Tracked.
  await fill();
  const before = await rows();
  await page.click('.top .pill:has-text("Track Changes")');
  await wait(150);
  await put('Rotor');
  await K('Enter');
  await type('L_s');
  await K('Tab');
  await type('Inductance');
  ok('a tracked row', (await rows())[2].endsWith('#ins'), await rows());
  await put('Load');
  await page.click('.tab.ctx:has-text("Nomenclature")');
  await page.click('.pane:not([hidden]) button[aria-label="Delete row"]');
  await wait(50);
  ok('a tracked deletion', (await rows()).at(-1).endsWith('#del'), await rows());
  await shot('nomen-track');
  await wait(500);
  await built(page);
  ok('PDF with marks', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
  await page.click('.tab:has-text("Review")');
  await page.click('button[aria-label="Reject all"]');
  await page.click('dialog .primary');
  await wait(300);
  ok('Reject all', JSON.stringify(await rows()) === JSON.stringify(before), await rows());
  await page.click('.top .pill:has-text("Track Changes")');
  // Kept over a reload.
  await wait(1500);
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  await wait(300);
  ok('there after a reload', JSON.stringify(await rows()) === JSON.stringify(before), await rows());
  await built(page);
  ok('PDF builds', /built in/.test(await page.textContent('.build')), await page.textContent('.build'));
  await shot('nomen-final');
  // On the finished page.
  await wait(500);
  const c = await page.evaluate(() => {
    const v = __app.view;
    let p = -1;
    v.state.doc.descendants((n, q) => {
      if (n.isText && n.text.includes('Rotor angle')) p = q + 11;
    });
    const c = __app.pages.probe().spot(p);
    if (!c) return null;
    const r = __app.pdf.page(c.page).getBoundingClientRect(),
      z = __app.pdf.size(c.page);
    return { p, x: r.left + (c.x / z.width) * r.width, y: r.top + ((c.y - 3) / z.height) * r.height };
  });
  if (c) {
    await page.mouse.click(c.x, c.y);
    ok('a click on the page goes to the meaning', (await page.evaluate(() => __app.view.state.selection.head)) === c.p);
    await type(' (rad)');
    await K('Enter');
    await type('P_m');
    await K('Enter');
    await type('Power');
    await wait(1200);
    await built(page);
    ok('typed on the page', (await rows()).slice(1, 3).join('|') === 'θ↓r=Rotor angle (rad)|/P↓m=Power', await rows());
    await shot('nomen-page');
  } else ok('the meaning is found on the page', false);
} catch (e) {
  failed++;
  console.log('FAIL', e.message);
  await shot('nomen-fail');
}
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
