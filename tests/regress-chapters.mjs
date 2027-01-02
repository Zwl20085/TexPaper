// Writing in one chapter of a book: its end, its list of references, what is copied from it. node tests/regress-chapters.mjs. Run `npm run build` first. ONLY=BK16 runs single steps.
import assert from 'node:assert/strict';
import {
  start,
  step,
  done,
  ev,
  type,
  K,
  W,
  caret,
  build,
  put,
  p,
  h,
  eq,
  fn,
  cite,
  bib,
  table,
  body,
  raw,
  track,
  all,
  li,
  tab,
  btn,
} from './regress-lib.mjs';
const { page } = await start();
const LOOK = { attrs: { layout: { look: 'book' } } },
  refs = [
    bib('ref:a', 'First A. Author, Made-up work A, 2020.'),
    bib('ref:b', 'Second B. Author, Made-up work B, 2021.'),
  ];
const two = (...last) =>
    put([p('Text of one.'), ...last, h('Second', 'sec:two'), p('Text of two.')], { ...LOOK, refs }),
  low = (dy) =>
    ev((dy) => {
      const e = [...document.querySelectorAll('.doc > :is(.eq, .tb, .raw, p)')]
          .filter((x) => x.getClientRects().length)
          .at(-1),
        r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.bottom + dy];
    }, dy);
const ends = {
  equation: eq('c=d'),
  table: table([
    ['A', 'B'],
    ['1', '2'],
  ]),
  code: raw('\\begin{center}x\\end{center}'),
};
await step('[BK16] text goes on behind an equation, a table or code at the end of a chapter', async () => {
  for (const [name, x] of Object.entries(ends)) {
    for (const how of [8, 15, 50, 100, 'Control+End', 'ArrowDown']) {
      await two(x);
      await caret('Text of one.');
      if (typeof how === 'number') await page.mouse.click(...(await low(how)));
      else if (how === 'ArrowDown') for (let i = 0; i < 6; i++) await K(how);
      else await K(how);
      await type('After');
      const b = await body(),
        k = b.findIndex((l) => /heading: Second/.test(l));
      assert.equal(b[k - 1], 'paragraph: After', `${name}, ${how}: ${JSON.stringify(b)}`);
      assert.equal(b.filter((l) => l.includes('After')).length, 1);
    }
  }
});
await step('[BK42] the new line at the end of a chapter stands before its list of references', async () => {
  const shown = () =>
    ev(() =>
      [...document.querySelectorAll('.doc > *')]
        .filter((x) => x.getClientRects().length)
        .map((x) => (x.matches('.chrefs') ? 'LIST' : x.matches('.eq') ? 'EQ' : x.textContent.slice(0, 12))),
    );
  for (const how of ['click', 'Control+End', 'ArrowDown']) {
    await put([p('Text ', cite('ref:a'), ' of one.'), eq('c=d'), h('Second', 'sec:two'), p('Text of two.')], {
      ...LOOK,
      refs,
    });
    await caret(' of one.');
    await W(150);
    if (how === 'click') await page.mouse.click(...(await low(8)));
    else if (how === 'ArrowDown') for (let i = 0; i < 3; i++) await K(how);
    else await K(how);
    await type('After');
    await W(150);
    const l = await shown();
    assert.deepEqual(l.slice(-3), ['EQ', 'After', 'LIST'], `${how}: ${JSON.stringify(l)}`);
  }
});
await step('[BK43] a line that nobody writes in leaves nothing behind', async () => {
  for (const [name, x] of Object.entries(ends)) {
    await two(x);
    await caret('Text of one.');
    await W(900);
    const was = await ev(() => JSON.stringify(__app.view.state.doc.toJSON())),
      tex = await ev(() => __app.toLatex(__app.view.state.doc).tex),
      note = await page.innerText('.saved');
    for (const how of ['click', 'Control+End', 'Control+a']) {
      if (how === 'click') await page.mouse.click(...(await low(15)));
      else await K(how);
      if (how === 'Control+a') await K('Control+c');
      assert.equal(await ev(() => __app.toLatex(__app.view.state.doc).tex), tex, `${name}, ${how}: LaTeX`);
      assert.equal(await page.innerText('.saved'), note);
      await caret('Text of one.');
      assert.equal(await ev(() => JSON.stringify(__app.view.state.doc.toJSON())), was, `${name}, ${how}`);
    }
    await type('Z');
    await K('Control+z');
    assert.equal(await ev(() => JSON.stringify(__app.view.state.doc.toJSON())), was, `${name}: undo`);
  }
});
await step('[BK44] a chapter that is deleted whole keeps its empty title, whatever it ended in', async () => {
  for (const x of [...Object.values(ends), p()])
    for (const tracked of [false, true]) {
      await put([p('Text of one.'), h('Second', 'sec:two'), p('Text of two.'), x, h('Third', 'sec:three'), p('End.')], {
        ...LOOK,
        refs,
      });
      await track(tracked);
      await caret('Text of two.');
      await K('Control+a', 'Delete');
      await type('New title');
      await track(false);
      const b = await body();
      assert.ok(
        b.some((l) => /^heading: .*New title/.test(l)),
        `${x.type}, ${tracked}: ${JSON.stringify(b)}`,
      );
      assert.ok(b.includes('paragraph: Text of one.'), JSON.stringify(b));
    }
});
await step('[BK17] Ctrl+A takes the whole chapter with the equation at its end', async () => {
  for (const x of Object.values(ends)) {
    await two(x);
    await caret('Text of one.');
    await K('Control+a', 'Delete');
    const b = await body();
    assert.ok(!b.some((l) => /equation|table|raw/.test(l)), JSON.stringify(b));
  }
});
await step('[BK18] after the text of a chapter is deleted, typing stays in that chapter', async () => {
  await two();
  await caret('Text of two.');
  await K('Control+a', 'Delete');
  await type('New title');
  await K('Enter');
  await type('New words.');
  const b = await body();
  assert.deepEqual(b.slice(-3), ['paragraph: Text of one.', 'heading: New title', 'paragraph: New words.']);
});
await step('[BK19] a citation copied from a later chapter keeps its number', async () => {
  await put(
    [p('One ', cite('ref:a'), '.'), h('Second', 'sec:two'), p('Two ', cite('ref:b'), ' and ', cite('ref:a'), '.')],
    {
      ...LOOK,
      refs,
    },
  );
  await caret('Two ', 'at');
  await K('Home', 'Shift+End');
  const c = await ev(() => {
    const d = new DataTransfer();
    document
      .querySelector('.doc')
      .dispatchEvent(new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true }));
    return [d.getData('text/plain'), d.getData('text/html').replace(/<[^>]*>/g, '')];
  });
  for (const x of c) assert.match(x, /Two \[1\] and \[2\]\./);
});
await step('[BK20] the right button on a work in the list of a chapter offers to edit it', async () => {
  await put([p('One ', cite('ref:a'), '.', fn('A note.')), h('Second', 'sec:two'), p('Two.')], { ...LOOK, refs });
  await caret('One');
  await W(300);
  for (const [q, label] of [
    ['.chrefs .bibitem', 'Edit reference…'],
    ['.pnotes .pnote', 'Edit footnote…'],
  ]) {
    await page.locator(q).first().click({ button: 'right' });
    assert.ok(await page.locator(`.menu.ctx >> text=${label}`).first().isVisible(), label);
    await K('Escape');
  }
  assert.match(await ev(() => __app.view.state.selection.$from.parent.textContent), /One/);
});
await step(
  '[BK21] a click on the list of references of a finished page opens the work and changes no text',
  async () => {
    await put(
      [p('One sentence of text ', cite('ref:a', 'ref:b'), ' with limits.'), h('Second', 'sec:two'), p('Two.')],
      { ...LOOK, refs },
    );
    await caret('One');
    await build();
    await page.click('.ph button:has-text("Edit on this page")');
    await W(1500);
    const at = async (words) =>
      ev(async (w) => {
        const d = await __app.pdf.source(0),
          c = (await (await d.doc.getPage(d.n + 1)).getTextContent()).items.filter((i) => i.str.trim()),
          it = c.find((i) => i.str.includes(w)),
          r = __app.pdf.page(0).getBoundingClientRect(),
          z = __app.pdf.size(0);
        return [
          r.left + ((it.transform[4] + 20) / z.width) * r.width,
          r.top + ((z.height - it.transform[5] - 3) / z.height) * r.height,
        ];
      }, words);
    const was = await body();
    await page.mouse.click(...(await at('References')));
    await W(200);
    assert.ok(!(await page.$('dialog[open]')));
    await page.mouse.click(...(await at('Second')));
    await page.waitForSelector('dialog[open]');
    assert.match(
      await ev(() =>
        [...document.querySelectorAll('dialog[open] input, dialog[open] textarea, dialog[open] .rich')]
          .map((x) => x.value ?? x.textContent)
          .join('|'),
      ),
      /Author/,
    );
    await K('Escape');
    assert.deepEqual(await body(), was);
    await page.click('.ph button:has-text("Back to the editor")');
  },
);
await step('[BK22] the running head of a long title leaves room for the page number', async () => {
  const long =
    'A Very Long Title of a Chapter about Reluctance, Flux, Torque and Losses in Machines with Magnets and Windings';
  await put([p('The text runs on. '.repeat(900))], LOOK);
  await ev((t) => {
    const v = __app.view;
    let q = 0;
    v.state.doc.descendants((n, o) => {
      if (n.type.name === 'heading') q = o;
    });
    v.dispatch(v.state.tr.insertText(t, q + 1, q + 1 + v.state.doc.nodeAt(q).content.size));
  }, long);
  await caret('The text');
  const b = await build();
  assert.doesNotMatch(b.log, /^!/m);
  const r = await ev(async () => {
    const d = await __app.pdf.source(0),
      z = __app.pdf.size(0),
      l = [];
    for (const k of [2, 3]) {
      const c = (await (await d.doc.getPage(k)).getTextContent()).items.filter((i) => i.str.trim());
      const top = Math.max(...c.map((i) => i.transform[5]));
      const head = c.filter((i) => Math.abs(i.transform[5] - top) < 2).sort((a, b) => a.transform[4] - b.transform[4]);
      l.push({
        text: head.map((i) => i.str).join(' '),
        left: head[0].transform[4],
        right: head.at(-1).transform[4] + head.at(-1).width,
        w: z.width,
      });
    }
    return l;
  });
  for (const x of r) {
    assert.ok(x.left > 118 && x.right < x.w - 118, JSON.stringify(x));
    assert.match(x.text, /\b[23]\b/);
    assert.match(x.text, /A Very Long Title/);
  }
});
await step('[BK47] a chapter rewritten with Track Changes stays apart from the next one', async () => {
  const list = { type: 'bullet_list', content: [li(p('Point a.')), li(p('Point b.'))] };
  for (const [name, x] of Object.entries({ ...ends, text: p('Last words.'), list }))
    for (const how of ['Delete', 'Control+x', 'over', 'from the middle']) {
      await put([p('Text of one.'), h('Second', 'sec:two'), p('Text of two.'), x, h('Third', 'sec:three'), p('End.')], {
        ...LOOK,
        refs,
      });
      const was = await body();
      await track(true);
      await caret('Text of two.');
      if (how === 'from the middle') {
        await caret('Text of');
        await caret('Text of two', 'after');
        await K('Control+Shift+End');
      } else await K('Control+a');
      if (how !== 'over') await K(how.includes('+') ? how : 'Delete');
      await type('New words');
      const held = await ev(() => JSON.stringify(__app.view.state.doc.toJSON()));
      await all(false);
      assert.deepEqual(await body(), was, `${name}, ${how}: rejected`);
      await K('Control+z');
      assert.equal(await ev(() => JSON.stringify(__app.view.state.doc.toJSON())), held);
      await all(true);
      await track(false);
      const b = await body();
      // The same keys without Track Changes give the same chapter.
      await put([p('Text of one.'), h('Second', 'sec:two'), p('Text of two.'), x, h('Third', 'sec:three'), p('End.')], {
        ...LOOK,
        refs,
      });
      await caret('Text of two', 'after');
      await K(how === 'from the middle' ? 'Control+Shift+End' : 'Control+a');
      if (how !== 'over') await K(how.includes('+') ? how : 'Delete');
      await type('New words');
      const plain = (l) => l.filter((y) => y !== 'paragraph: ');
      assert.deepEqual(plain(b), plain(await body()), `${name}, ${how}`);
      assert.ok(b.length - plain(b).length < 2, `${name}, ${how}: ${JSON.stringify(b)}`);
    }
  // The same without Track Changes, where the chapter ends in a list.
  await put([p('Text of one.'), h('Second', 'sec:two'), p('Text of two.'), list, h('Third', 'sec:three'), p('End.')], {
    ...LOOK,
    refs,
  });
  await caret('Text of two.');
  await K('Control+a', 'Control+x');
  await type('New title');
  const b = await body();
  assert.ok(b.includes('heading: New title') && b.includes('heading: Third'), JSON.stringify(b));
});
await step(
  '[BK54] a chapter rewritten three times takes its sections along and leaves the next one alone',
  async () => {
    const list = { type: 'bullet_list', content: [li(p('Point a.')), li(p('Point b.'))] };
    const nested = {
      type: 'bullet_list',
      content: [li(p('Point a.'), { type: 'bullet_list', content: [li(p('Point b.'))] })],
    };
    for (const [x, go] of [eq('c=d'), p('Last words.'), list, nested].flatMap((x) =>
      ['Delete', 'Control+x', 'over'].map((go) => [x, go]),
    )) {
      await put(
        [
          p('Text of one.'),
          h('Second', 'sec:two'),
          h('Inner', 'sec:in', 2),
          p('Text of two.'),
          h('Deep', 'sec:deep', 3),
          x,
          h('Third', 'sec:three'),
          p('End.'),
        ],
        { ...LOOK, refs },
      );
      const was = await body();
      await track(true);
      await caret('Text of two.');
      for (const w of ['First', 'Again', 'Last']) {
        await K('Control+a', ...(go === 'over' ? [] : [go]));
        await type(w);
      }
      await W(600); // Undo takes typing and what follows within half a second as one.
      await all(false);
      assert.deepEqual(await body(), was);
      await K('Control+z');
      await all(true);
      await track(false);
      const b = (await body()).filter((l) => l !== 'paragraph: ');
      assert.deepEqual(
        b,
        ['paragraph: Text of one.', 'heading: Last', 'heading: Third', 'paragraph: End.'],
        `${x.type}, ${go}`,
      );
    }
  },
);
await step('[BK57] Enter after a rewritten title begins the text, also with Track Changes on', async () => {
  const list = { type: 'bullet_list', content: [li(p('Point a.')), li(p('Point b.'))] },
    base = (x) => [p('Text of one.'), h('Second', 'sec:two'), p('Text of two.'), x, h('Third', 'sec:three'), p('End.')];
  for (const x of [p('Last words.'), eq('c=d'), list])
    for (const look of ['book', 'ieee'])
      for (const go of look === 'book' ? ['Delete', 'over'] : ['Delete']) {
        await put(base(x), { attrs: { layout: { look } }, refs });
        const was = await body();
        await track(true);
        for (const w of ['Newone', 'Second try']) {
          if (look === 'book') {
            await caret(w === 'Newone' ? 'Text of two.' : 'Body of Newone.');
            await K('Control+a');
            if (go !== 'over') await K(go);
          } else {
            if (w !== 'Newone') break;
            await ev(() => {
              const v = __app.view;
              let a;
              v.state.doc.descendants((n, q) => {
                if (n.isTextblock && n.textContent === 'Second') a = q + 1;
              });
              v.dispatch(v.state.tr.setSelection(TS.create(v.state.doc, a, a + 6)));
              v.focus();
            });
            await K(go);
          }
          await type(w);
          await K('Enter');
          await type(`Body of ${w}.`);
        }
        await W(600);
        await all(false);
        assert.deepEqual(await body(), was, `${x.type}, ${look}, ${go}: rejected`);
        await K('Control+z');
        await all(true);
        await track(false);
        const b = (await body()).filter((l) => l !== 'paragraph: ');
        if (look === 'book')
          assert.deepEqual(
            b,
            [
              'paragraph: Text of one.',
              'heading: Second try',
              'paragraph: Body of Second try.',
              'heading: Third',
              'paragraph: End.',
            ],
            `${x.type}, ${go}`,
          );
        else
          assert.deepEqual(b.slice(1, 4), ['heading: Newone', 'paragraph: Body of Newone.', 'paragraph: Text of two.']);
      }
  // Two authors, one over the other's title and the first old paragraph: each old paragraph keeps its own end.
  for (const look of ['book', 'ieee']) {
    await put([h('Old title', 'sec:old'), p('First text.'), p('Second text.')], { attrs: { layout: { look } }, refs });
    const was = await body(),
      by = (name) => ev((n) => localStorage.setItem('author', n), name),
      over = (from, to) =>
        ev(
          ([from, to]) => {
            const v = __app.view;
            let a, b;
            v.state.doc.descendants((n, q) => {
              if (!n.isText) return;
              if (n.text.includes(from)) a ??= q + n.text.indexOf(from);
              if (n.text.includes(to)) b = q + n.text.indexOf(to) + to.length;
            });
            v.dispatch(v.state.tr.setSelection(TS.create(v.state.doc, a, b)));
            v.focus();
          },
          [from, to],
        );
    await track(true);
    for (const [name, from, to] of [
      ['Bea', 'Old title', 'Old title'],
      ['Ann', 'Bea title', 'First text.'],
    ]) {
      await by(name);
      await over(from, to);
      await type(`${name} title`);
      await K('Enter');
      await type(`${name} text.`);
    }
    await W(600);
    await all(false);
    assert.deepEqual(await body(), was, `two authors, ${look}: rejected`);
    await track(false);
    await by('');
  }
});
await step('[BK48] the cursor after a chapter is moved or deleted, and the line that goes with it', async () => {
  const lines = (b) => b.filter((l) => l === 'paragraph: ').length,
    menuOf = async (title, item) => {
      await page.click(`.outline button:has-text("${title}")`, { button: 'right' });
      await page.click(`.menu >> text="${item}"`);
    };
  await tab('View');
  await btn('Navigation');
  await two(eq('c=d'));
  await caret('Text of one.');
  await K('Control+End');
  await W(300);
  assert.match(await page.innerText('.outline [aria-current]'), /Introduction|Title|1/);
  assert.doesNotMatch(await page.innerText('.outline [aria-current]'), /Second/);
  await menuOf('Second', 'Move up');
  await W(300);
  assert.equal(lines(await body()), 0, JSON.stringify(await body()));
  await put([p('Text of one.'), h('Second', 'sec:two'), p('Text of two.')], { ...LOOK, refs });
  await caret('Text of two.');
  await W(300);
  await menuOf('Second', 'Delete…');
  await page.click('dialog .primary');
  await W(200);
  await type(' More');
  assert.ok((await body()).includes('paragraph: Text of one. More'), JSON.stringify(await body()));
  // With Track Changes on, and after Cancel.
  const last = [
    p('Text of one.'),
    table([
      ['A', 'B'],
      ['1', '2'],
    ]),
    h('Second', 'sec:two'),
    p('Text of two.'),
  ];
  await put(last, { ...LOOK, refs });
  await track(true);
  await caret('Text of two.');
  await W(300);
  await menuOf('Second', 'Delete…');
  await page.click('dialog .primary');
  await W(200);
  await type(' More');
  assert.ok(
    (await body()).some((l) => l.startsWith('paragraph: Text of one. More')),
    JSON.stringify(await body()),
  );
  await track(false);
  await two(eq('c=d'));
  await caret('Text of one.');
  await K('Control+End');
  await W(300);
  await menuOf('Introduction', 'Delete…');
  await K('Escape');
  await W(200);
  await type('Still here');
  const c = await body();
  assert.equal(c[c.indexOf('heading: Second') - 1], 'paragraph: Still here', JSON.stringify(c));
});
await done();
