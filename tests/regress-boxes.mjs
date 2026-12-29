// A plain click on authors, references, biographies and marks opens their box; everything else about the mouse stays. node tests/regress-boxes.mjs [part of a name]
import { run } from './cases/run.mjs';
const R = [
    ['a', 'A. Bee and C. Dee, “First thing,” J. Tests, vol. 1, no. 2, pp. 3–4, 2001.'],
    ['b', 'E. Eff, “Second thing,” J. Tests, vol. 5, 2002.'],
    ['c', 'Something without a form'],
  ],
  paper = (h) => h.paper(['h One', 'p Words in the text.', 'p More words.'], R),
  box = (h) => h.page.locator('dialog[open]').last(),
  title = async (h) => ((await h.page.locator('dialog[open]').count()) ? box(h).locator('h2').textContent() : '');
const at = (h, t, off = 1) =>
    h.page.evaluate(
      ([t, off]) => {
        const v = __app.view;
        let r = -1;
        v.state.doc.descendants((n, o) => {
          if (r < 0 && n.isText && n.text.includes(t)) r = o + n.text.indexOf(t) + off;
        });
        const e = v.domAtPos(r).node;
        (e.nodeType === 1 ? e : e.parentElement).scrollIntoView({ block: 'center' });
        const c = v.coordsAtPos(r);
        return [c.left, (c.top + c.bottom) / 2];
      },
      [t, off],
    ),
  click = async (h, t, o) => {
    await h.page.mouse.click(...(await at(h, t)), o);
    await h.wait(150);
  };
const field = (h, l) => box(h).locator(`[role=textbox][aria-label="${l}"]`),
  fill = async (h, l, t) => {
    await field(h, l).click();
    await h.key('Control+a');
    await h.type(t);
    await h.wait(40);
  },
  press = async (h, l) => {
    await box(h).locator(`button:text-is("${l}")`).click();
    await h.wait(150);
  },
  authors = (h) =>
    h.page.evaluate(() => {
      let o = '';
      __app.view.state.doc.child(1).forEach((n) => {
        if (!n.marks.some((m) => m.type.name === 'del'))
          o += n.marks.some((m) => m.type.name === 'em') ? `_${n.text}_` : n.text;
      });
      return o;
    });
const same = (a, b) => (JSON.stringify(a) === JSON.stringify(b) ? true : a),
  addBtn = async (h) => {
    await h.page.click('.tab:text-is("References")');
    await h.page.click('.pane:not([hidden]) button[aria-label="Add references"]');
    await h.wait(200);
  };
const insert = (h, type, attrs, where) =>
  h.page.evaluate(
    ([t, a, w]) => {
      const v = __app.view;
      let r = -1;
      v.state.doc.descendants((n, o) => {
        if (r < 0 && n.isText && n.text.includes(w)) r = o + n.text.indexOf(w) + w.length;
      });
      v.dispatch(v.state.tr.insert(r, __app.schema.nodes[t].create(a)));
    },
    [type, attrs, where],
  );
await run({
  '[BX1] a click on a reference opens its fields, and Save changes only that': async (h) => {
    await paper(h);
    await click(h, 'Second thing');
    if ((await title(h)) !== 'Reference [2]') return await title(h);
    await fill(h, 'Volume', '7');
    await fill(h, 'Pages', '10-12');
    await press(h, 'Save');
    return same(
      (await h.refs()).map((x) => x[1]),
      [R[0][1], 'E. Eff, “Second thing,” J. Tests, vol. 7, pp. 10–12, 2002.', R[2][1]],
    );
  },
  '[BX1] Escape changes nothing and leaves the cursor where the click was': async (h) => {
    await paper(h);
    const was = await h.json();
    await click(h, 'Second thing');
    await fill(h, 'Volume', '99');
    await h.key('Escape');
    if ((await h.json()) !== was) return 'changed';
    await h.type('X');
    return /SXecond/.test(await h.text()) || h.text();
  },
  '[BX1] “Edit as text” gives the line back to the keyboard until the cursor leaves it': async (h) => {
    await paper(h);
    await click(h, 'Second thing');
    await press(h, 'Edit as text on the page');
    await h.type('Q');
    await click(h, 'Tests, vol. 5');
    if (await title(h)) return 'opened again';
    await h.type('Z');
    if (!/SQecond.*TZests, vol. 5/.test(await h.text())) return h.text();
    await click(h, 'More words');
    await click(h, 'First thing');
    return same(await title(h), 'Reference [1]');
  },
  '[BX1] dragging, Shift and the right button select and open nothing': async (h) => {
    await paper(h);
    await h.sweep('Bee and', 'thing,” J. Tests, vol. 5');
    if (await title(h)) return 'drag opened';
    const n = await h.page.evaluate(() => __app.view.state.selection.to - __app.view.state.selection.from);
    if (n < 60) return n;
    await h.copy();
    await h.page.keyboard.down('Shift');
    await click(h, 'First thing');
    await h.page.keyboard.up('Shift');
    if (await title(h)) return 'Shift opened';
    await h.page.mouse.click(...(await at(h, 'First thing')), { button: 'right' });
    await h.wait(100);
    if (await title(h)) return 'right opened';
    await h.page.click('.ctx button:has-text("Edit reference")');
    await h.wait(150);
    return same(await title(h), 'Reference [1]');
  },
  '[BX1] Alt+Enter opens the box, and one without a form is shown as text': async (h) => {
    await paper(h);
    await h.select('without');
    await h.key('Alt+Enter');
    if ((await field(h, 'Reference').textContent()) !== R[2][1]) return 'no text';
    await box(h).locator('select').selectOption('article');
    if ((await field(h, 'Title').textContent()) !== R[2][1]) return 'the text is gone';
    await fill(h, 'Title', 'New title');
    await fill(h, 'Journal', 'Proc. X');
    await h.key('Enter');
    await h.wait(100);
    return same((await h.refs())[2][1], '“New title,” Proc. X.');
  },
  '[BX1] an equation and italics in a title live through the box': async (h) => {
    await paper(h);
    await insert(h, 'inline_math', { latex: 'x^2' }, 'Second');
    const was = await h.json();
    await click(h, 'E. Eff');
    if (!(await box(h).locator('.rich .katex').count())) return 'not shown';
    await press(h, 'Save');
    return (await h.json()) === was || 'changed';
  },
  '[BX1] Delete takes the reference out, Ctrl+Z brings it back': async (h) => {
    await paper(h);
    await click(h, 'Second thing');
    await press(h, 'Delete');
    if ((await h.refs()).length !== 2) return h.refs();
    await h.key('Control+z');
    return (await h.refs()).length === 3;
  },
  '[BX2] Track Changes records what a box changed, and Reject all takes it back': async (h) => {
    await paper(h);
    await insert(h, 'citation', { ids: ['a'] }, 'Words');
    const plain = (j) => j.replace(/"track":(true|false),?/g, '');
    await h.track();
    const was = await h.text(),
      sum = await h.sum();
    await click(h, 'Second thing');
    await fill(h, 'Volume', '77');
    await press(h, 'Save');
    await click(h, 'A. Author');
    await field(h, 'Name').first().click();
    await h.key('End');
    await h.type(' Jones');
    await press(h, 'Close');
    await h.page.locator('.doc p .cite').first().click();
    await h.wait(200);
    await box(h).locator('.picklist input').nth(1).check();
    await press(h, 'Insert');
    const n = await h.page.evaluate(() => {
      let k = 0;
      __app.view.state.doc.descendants((n) => {
        if (n.isInline && n.marks.some((m) => /^(ins|del)$/.test(m.type.name))) k++;
      });
      return k;
    });
    if (n < 5) return `only ${n} marks`;
    if (!/vol\. 77/.test(await h.text())) return h.text();
    await h.all('Reject');
    void plain;
    return ((await h.text()) === was && (await h.sum()) === sum) || h.text();
  },
  '[BX3] the authors’ box takes one after the other and stays until it is closed': async (h) => {
    await paper(h);
    await click(h, 'A. Author');
    if ((await title(h)) !== 'Authors') return await title(h);
    const add = async (n, m) => {
      await box(h).locator('.fresh [role=textbox]').click();
      await h.type(n);
      await box(h).locator('.fresh input').fill(m);
      await press(h, 'Insert');
    };
    await add('B. Bee', 'Member, IEEE');
    if ((await title(h)) !== 'Authors') return 'closed';
    if ((await authors(h)) !== 'A. Author and B. Bee, _Member, IEEE_') return authors(h);
    await add('C. Dee', '');
    if ((await authors(h)) !== 'A. Author, B. Bee, _Member, IEEE_, and C. Dee') return authors(h);
    await box(h).locator('.people button[aria-label="Move up"]').nth(1).click();
    await box(h).locator('.people button[aria-label="Remove"]').nth(2).click();
    await box(h).locator('.fresh [role=textbox]').click();
    await h.type('D. Eff');
    await h.page.click('dialog[open] .x');
    await h.wait(150);
    return !(await title(h)) && same(await authors(h), 'B. Bee, _Member, IEEE_, A. Author, and D. Eff');
  },
  '[BX3] closing the authors’ box at once changes nothing, also with footnotes in the line': async (h) => {
    await paper(h);
    await insert(h, 'footnote', { text: 'Now elsewhere' }, 'A. Author');
    const was = await h.json();
    await click(h, 'A. Author');
    await h.key('Escape');
    return (await h.json()) === was || 'changed';
  },
  '[BX4] many references at once, and the box stays for more': async (h) => {
    await paper(h);
    await addBtn(h);
    const ta = box(h).locator('textarea[aria-label="New references"]');
    await ta.fill(
      'Fox, A., & Hay, B. (2020). A study of drives. IEEE Transactions on Power Electronics, 35(4), 100-110.\n\n@article{k, author={Dee, Carl}, title={Coded}, journal={J}, year=2001}\n\nOdd words here, 2004.',
    );
    await h.wait(80);
    if (!/^3 references found/.test(await box(h).locator('[role=status]').textContent()))
      return box(h).locator('[role=status]').textContent();
    await press(h, 'Insert');
    if ((await title(h)) !== 'Add references' || (await ta.inputValue())) return 'closed or not cleared';
    if ((await h.refs()).length !== 6 || (await box(h).locator('.added .pick').count()) !== 3) return h.refs();
    await ta.fill('10.1109/TPEL.2020.1');
    await press(h, 'Insert');
    if ((await h.refs()).length !== 6) return 'DOI became a reference';
    await box(h).locator('button:text-is("Fill in one")').click();
    await fill(h, 'Title', 'By hand');
    await press(h, 'Insert');
    if (await field(h, 'Title').textContent()) return 'not cleared';
    await box(h).locator('.added .pick').nth(3).click();
    await h.wait(200);
    await box(h).locator('select').selectOption('web');
    await fill(h, 'Title', 'Odd words');
    await press(h, 'Save');
    if ((await title(h)) !== 'Add references') return 'the first box is gone';
    await press(h, 'Close');
    const r = (await h.refs()).map((x) => x[1]).slice(3);
    return same(r, [
      'A. Fox and B. Hay, “A study of drives,” IEEE Trans. Power Electron., vol. 35, no. 4, pp. 100–110, 2020.',
      'C. Dee, “Coded,” J, 2001.',
      '“Odd words.”',
      '“By hand.”',
    ]);
  },
  '[BX5] citations, cross-references, footnotes and biographies': async (h) => {
    await paper(h);
    await insert(h, 'footnote', { text: 'Old note' }, 'Words');
    await insert(h, 'crossref', { target: 'sec:1' }, 'More');
    await h.page.locator('.doc .fn').click();
    await h.wait(150);
    await box(h).locator('textarea').fill('New note');
    await press(h, 'OK');
    await h.page.locator('.doc .xref').click();
    await h.wait(150);
    if ((await title(h)) !== 'Cross-reference') return 'no cross-reference box';
    await box(h).locator('input').check();
    await press(h, 'OK');
    await h.page.evaluate(() => {
      const v = __app.view,
        N = __app.schema.nodes,
        t = (x) => __app.schema.text(x);
      v.dispatch(
        v.state.tr.insert(
          v.state.doc.content.size,
          N.biography.create({ photo: '' }, [
            N.bio_name.create(null, t('Ann Bee')),
            N.bio_text.create(null, t('received a degree.')),
          ]),
        ),
      );
    });
    await click(h, 'received a');
    if (await title(h)) return 'the free text opened a box';
    await click(h, 'Ann Bee');
    await fill(h, 'Name', 'Anna Bee');
    await press(h, 'Save');
    return h.page.evaluate(() => {
      const o = [];
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'footnote') o.push(n.attrs.text);
        if (n.type.name === 'crossref') o.push(n.attrs.bare);
      });
      return (
        (o.join() === 'New note,true' && __app.view.state.doc.lastChild.textContent === 'Anna Beereceived a degree.') ||
        o
      );
    });
  },
  '[BX6] on the finished page too, and dragging there still selects': async (h) => {
    await paper(h);
    await insert(h, 'citation', { ids: ['a'] }, 'Words');
    await h.built();
    await h.page.click('.ph button:has-text("Edit on this page")');
    await h.wait(1200);
    const spot = (t) =>
      h.page.evaluate((t) => {
        const v = __app.view;
        let r = -1;
        v.state.doc.descendants((n, o) => {
          if (r < 0 && (n.isText ? n.text.includes(t) : n.type.name === t))
            r = o + (n.isText ? n.text.indexOf(t) + 2 : 0);
        });
        const s = __app.pages.probe().spot(r),
          e = __app.pdf.page(s.page).getBoundingClientRect(),
          z = __app.pdf.size(s.page);
        return [
          e.left + ((s.x + (v.state.doc.nodeAt(r).isText ? 0 : 5)) / z.width) * e.width,
          e.top + ((s.y - 3) / z.height) * e.height,
        ];
      }, t);
    const tap = async (t) => {
      await h.page.mouse.click(...(await spot(t)));
      await h.wait(250);
      const x = await title(h);
      if (x) await h.key('Escape');
      return x;
    };
    const got = [await tap('Second thing'), await tap('A. Author'), await tap('citation'), await tap('More words')];
    await h.page.mouse.move(...(await spot('Second thing')));
    await h.page.mouse.down();
    await h.page.mouse.move(...(await spot('Tests, vol. 5')), { steps: 6 });
    await h.page.mouse.up();
    await h.wait(150);
    got.push(
      await title(h),
      await h.page.evaluate(() => __app.view.state.selection.to - __app.view.state.selection.from > 8),
    );
    return same(got, ['Reference [2]', 'Authors', 'Citation', '', '', true]);
  },
});
