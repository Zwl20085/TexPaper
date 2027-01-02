// Problems found by drafting, in Track Changes: node tests/regress-track.mjs. Run `npm run build` first. ONLY=a43,a44 runs single steps.
import assert from 'node:assert/strict';
import {
  start,
  step,
  done,
  p,
  br,
  h,
  ul,
  li,
  fig,
  table,
  put,
  ev,
  body,
  type,
  K,
  caret,
  select,
  tab,
  btn,
  tex,
  paste,
  eq,
  ref,
  build,
  choose,
  picture,
  reopen,
  track,
  all,
  json,
  W,
} from './regress-lib.mjs';
const { page } = await start();
await ev(() => localStorage.setItem('author', 'Ann Doe'));
const now = async () => JSON.stringify((await json()).content),
  marks = () =>
    ev(() => {
      let k = 0;
      __app.view.state.doc.descendants((n) => {
        if (n.attrs.tc || n.marks?.some((m) => /^(ins|del)$/.test(m.type.name))) k++;
      });
      return k;
    });
/** Does something with tracking on; rejecting it all must give the paper back exactly. */
const back = async (name, f) => {
  await track();
  const was = await now();
  await f();
  assert.ok(await marks(), `${name}: nothing was recorded`);
  await all(false);
  const is = await now();
  if (is !== was) {
    let i = 0;
    while (was[i] === is[i]) i++;
    assert.fail(`${name}: ${was.slice(Math.max(0, i - 60), i + 60)} | ${is.slice(Math.max(0, i - 60), i + 60)}`);
  }
};
const cutPaste = async (a, b, to) => {
  await select(a, b);
  const x = await ev(() => {
    const v = __app.view;
    return v.serializeForClipboard(v.state.selection.content()).dom.innerHTML;
  });
  await K('Delete');
  await caret(to);
  await paste(x);
};
const list = ul('One', 'Two', 'Three');

await step('[a43] Enter inside a list makes a new point', async () => {
  await put([p('Text'), list, p('After')]);
  await track();
  await caret('One');
  await K('Enter');
  await type('New');
  assert.deepEqual(
    await ev(() => {
      const o = [];
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'list_item') o.push([n.childCount, n.textContent]);
      });
      return o;
    }),
    [
      [1, 'One'],
      [1, 'New'],
      [1, 'Two'],
      [1, 'Three'],
    ],
  );
});
await step('[a44] a deleted and an added table row can be rejected', async () => {
  for (const b of ['Delete row', 'Add row']) {
    await put([
      p('Text'),
      table([
        ['Name', 'Unit'],
        ['Bus', 'volt'],
        ['Load', 'watt'],
      ]),
    ]);
    await caret('Bus');
    await back(b, async () => {
      await tab('Table');
      await btn(b);
    });
  }
});
await step(
  '[a45] Backspace at the start of a list point and Enter at the start of a heading are recorded',
  async () => {
    await put([p('Text'), list, h('Method', 'sec:m'), p('How.')]);
    await caret('Two', 'at');
    await back('Backspace', () => K('Backspace'));
    await caret('Method', 'at');
    await back('Enter', () => K('Enter'));
  },
);
await step('[a46] text moved together with part of a list or caption can be rejected', async () => {
  await put([p('The converter is used here.'), list, p('Later text.')]);
  await back('list', () => cutPaste('is used', 'On', 'Later'));
  const a = await picture();
  await put([p('The converter is used here.'), fig('fig:a', 'Waveforms of it', [a]), p('Later text.')]);
  await back('caption', () => cutPaste('is used', 'Wave', 'Later'));
});
await step('[a47] Accept all leaves no marks behind when a deletion crosses cells or runs into a figure', async () => {
  await put([
    p('Before it'),
    table([
      ['a1', 'b1'],
      ['c1', 'd1'],
    ]),
    p('After it'),
  ]);
  await track();
  await select('Before', 'c1');
  await K('Delete');
  await all(true);
  assert.equal(await marks(), 0);
  const a = await picture();
  await put([h('Method', 'sec:m'), p('Words'), fig('fig:a', 'Waveforms', [a]), p('After it')]);
  await track();
  await select('Method', 'Wave');
  await K('Delete');
  await all(true);
  assert.equal(await marks(), 0);
});
await step('[a48] a list point cut and pasted lower leaves no empty point', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await put([p('Text'), list, p('After')]);
  await track();
  await ev(() => {
    const v = __app.view;
    let a, b;
    v.state.doc.descendants((n, q) => {
      if (n.isText && n.text === 'One') a = q;
      if (n.isText && n.text === 'Two') b = q;
    });
    v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, a, b)));
    v.focus();
  });
  await K('Control+x');
  await caret('Three', 'at');
  await K('Control+v');
  await W(200);
  await all(true);
  const x = await ev(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'list_item') o.push(n.textContent);
    });
    return o;
  });
  assert.deepEqual(x, ['Two', 'One', 'Three']);
});
await step('[a49] a space at the start of an inserted word is kept on opening', async () => {
  await put([p('Old'), p('text here')]);
  await track();
  await caret('text here', 'at');
  await type(' new');
  await reopen();
});
await step('[a56] Delete at the end of a list point before a nested list can be rejected', async () => {
  await put([p('Text'), ul(li('One', ul('Inner')), 'Two'), p('Next')]);
  await caret('One');
  await back('nested', () => K('Delete'));
  await caret('Two');
  await back('last point', () => K('Delete'));
});
await step('[a58] Enter in a table cell is still recorded after opening', async () => {
  await put([
    p('Text'),
    table([
      ['Name', 'Value'],
      ['Bus', '400 V'],
    ]),
  ]);
  await track();
  await caret('400 V');
  await K('Enter');
  await reopen();
});
await step('[a85] Shift+F3 changes the case without repeating the word', async () => {
  await put([p('The word here')]);
  await track();
  await caret('her');
  for (let i = 0; i < 3; i++) await K('Shift+F3');
  await all(true);
  assert.equal((await body())[0].toLowerCase(), 'paragraph: the word here');
});
await step('[a86] a recorded line break is still recorded after opening', async () => {
  await put([p('One line here')]);
  await track();
  await caret('One line');
  await K('Shift+Enter');
  await reopen();
  await all(false);
  assert.equal((await body())[0], 'paragraph: One line here');
});
void br;
void tex;
void W;
void page;
await step('[a144] an equation on a new line leaves the paragraph before it alone in Track Changes', async () => {
  await put([p('Words that were here before.'), p('Beta.')]);
  await track();
  await caret('here before.');
  await K('Enter', 'Control+Shift+e');
  await page.waitForSelector('dialog math-field');
  await W(700);
  await type('a=b', 15);
  await page.click('dialog .primary');
  await W(250);
  const n = (await json()).content.filter(
    (x) => x.type === 'paragraph' && x.content?.[0]?.text === 'Words that were here before.',
  );
  await track(false);
  if (n.length !== 1 || n[0].content[0].marks?.length)
    throw new Error(`the paragraph is there ${n.length} times: ${n.map((x) => x.attrs.tc?.kind).join(' and ')}`);
});
/** A heading, an equation, a list and a figure, struck from "Gone one" to the last point; text and a second section stay. */
const struckPaper = async () => {
  await put(
    [
      p('Opening words.'),
      h('Gone one', 'sec:gone'),
      p('Gone text.'),
      eq('a=b', 'eq:gone'),
      p('Gone after it.'),
      ul('Gone point', 'Gone last'),
      h('Stays', 'sec:stays'),
      p('See ', ref('eq:gone'), ' and ', ref('eq:kept'), '.'),
      eq('c=d', 'eq:kept'),
    ],
    {},
  );
  await track();
  await select('Gone one', 'Gone last');
  await K('Delete');
  // The ends of the last point and of the list go as well, as when the selection runs on into the next section.
  await ev(() => {
    const v = __app.view,
      tr = v.state.tr.setMeta('untracked', true);
    let tc = null;
    v.state.doc.descendants((n) => {
      if (n.attrs.tc) tc = n.attrs.tc;
    });
    v.state.doc.descendants((n, q) => {
      if (n.type.name === 'paragraph' && n.textContent === 'Gone last') tr.setNodeAttribute(q, 'tc', tc);
    });
    v.dispatch(tr);
  });
  await track(false);
  await caret('Opening');
};
const look = () =>
  ev(() => {
    const seen = (e) => !!e.offsetParent,
      num = (q) => [...document.querySelectorAll(q)].filter(seen).map((e) => e.dataset.num.trim());
    return {
      heads: num('.doc .hd'),
      eqs: num('.doc .eq'),
      refs: num('.doc .ref'),
      points: [...document.querySelectorAll('.doc li')].filter(seen).length,
      nav: [...document.querySelectorAll('.outline button')].map((b) => b.textContent),
    };
  });
await step('[FV1] deleted headings, points and equations leave nothing behind in “Final, no markup”', async () => {
  await struckPaper();
  const was = await now();
  await choose('Markup shown', 'final');
  const a = await look();
  assert.deepEqual(a.heads, ['I.', 'II.']);
  assert.deepEqual(a.eqs, ['(1)']);
  assert.deepEqual(a.refs, ['??', '(1)']);
  assert.equal(a.points, 0);
  if (a.nav.length) assert.deepEqual(a.nav, ['I. Introduction', 'II. Stays']);
  const t = await ev(() => __app.toLatex(__app.view.state.doc, { final: true }).tex);
  assert.ok(!/\\item|section\{\}|itemize/.test(t.slice(t.indexOf('\\maketitle'))), t.slice(t.indexOf('\\maketitle')));
  await choose('Markup shown', 'show');
  assert.equal(await now(), was);
  assert.deepEqual((await look()).heads, ['I.', 'II.', 'III.']);
});
await step(
  '[FV2] a reference to a deleted equation is named as such and can be clicked, not called LaTeX code',
  async () => {
    await struckPaper();
    await choose('Markup shown', 'final');
    const { status } = await build(null);
    assert.match(status, /^1 reference points at something that was deleted/);
    await page.click('.status .build');
    assert.equal(await ev(() => __app.view.state.selection.node?.attrs.target), 'eq:gone');
  },
);
await step('[FV3] the status line says that deleted text is hidden, and shows it on a click', async () => {
  await struckPaper();
  const b = '.status .build:has-text("Deleted text is hidden")';
  assert.ok(!(await page.isVisible(b)));
  await choose('Markup shown', 'final');
  await page.click(b);
  await W(100);
  assert.ok(!(await page.isVisible(b)));
  assert.ok(await page.isVisible('.doc del:has-text("Gone text.")'));
});
await step('[FV4] what is typed right after a deletion in “Final, no markup” is in sight', async () => {
  await put([p('First.'), p('Second.'), p('Third.'), p('Fourth.')]);
  await track();
  await choose('Markup shown', 'final');
  await select('Second.', 'Third.');
  await K('Delete');
  await type('New');
  await W(100);
  assert.ok(await page.isVisible('.doc ins:has-text("New")'));
  await all(true);
  assert.deepEqual(await body(), ['paragraph: First.', 'paragraph: New', 'paragraph: Fourth.']);
});
await step('[BK46] a word typed over several paragraphs stays in one piece', async () => {
  await put([p('Alpha beta.'), p('Gamma delta.'), p('End.')]);
  await track();
  await select('pha beta.', 'Gamma');
  await type('NEWTEXT');
  const all0 = await ev(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.isText && n.marks.some((m) => m.type.name === 'ins')) o.push(n.text);
    });
    return o;
  });
  assert.deepEqual(all0, ['NEWTEXT']);
  await all(true);
  assert.deepEqual(await body(), ['paragraph: AlNEWTEXT delta.', 'paragraph: End.']);
});
await step('[BK56] words typed in place of a struck beginning stand there, not in the paragraph before', async () => {
  for (const over of [false, true]) {
    await put([p('First one.'), p('Second one.'), p('Third one.')]);
    await track(true);
    await ev(() => {
      const v = __app.view;
      let a, b;
      v.state.doc.descendants((n, q) => {
        if (n.isTextblock && n.textContent === 'Second one.') a = q + 1;
        if (n.isTextblock && n.textContent === 'Third one.') b = q + 7;
      });
      v.dispatch(v.state.tr.setSelection(TS.create(v.state.doc, a, b)));
      v.focus();
    });
    if (!over) await K('Delete');
    await type('New ');
    await all(true);
    await track(false);
    assert.deepEqual((await body()).slice(-2), ['paragraph: First one.', 'paragraph: New one.'], `over: ${over}`);
  }
  // From the start of a list item into a later one.
  await put([p('First one.'), ul('Second one.', 'Third one.')]);
  await track(true);
  await ev(() => {
    const v = __app.view;
    let a, b;
    v.state.doc.descendants((n, q) => {
      if (n.isTextblock && n.textContent === 'Second one.') a = q + 1;
      if (n.isTextblock && n.textContent === 'Third one.') b = q + 7;
    });
    v.dispatch(v.state.tr.setSelection(TS.create(v.state.doc, a, b)));
    v.focus();
  });
  await K('Delete');
  await type('New ');
  await all(true);
  await track(false);
  assert.deepEqual((await body()).slice(-2), ['paragraph: First one.', 'bullet_list: New one.']);
  // What is left keeps its own style.
  for (const [one, two, want] of [
    [h('Second one.', 'sec:two'), p('Third one.'), 'paragraph: New one.'],
    [p('Second one.'), h('Third one.', 'sec:two'), 'heading: New one.'],
  ]) {
    await put([p('First one.'), one, two]);
    await track(true);
    await ev(() => {
      const v = __app.view;
      let a, b;
      v.state.doc.descendants((n, q) => {
        if (n.isTextblock && n.textContent === 'Second one.') a = q + 1;
        if (n.isTextblock && n.textContent === 'Third one.') b = q + 7;
      });
      v.dispatch(v.state.tr.setSelection(TS.create(v.state.doc, a, b)));
      v.focus();
    });
    await K('Delete');
    await type('New ');
    await all(true);
    await track(false);
    assert.deepEqual((await body()).slice(-2), ['paragraph: First one.', want]);
  }
  // A struck equation is no reason to go on in what follows it.
  for (const next of [h('Third', 'sec:three'), p('Next one.')]) {
    await put([p('First one.'), eq('a=b'), next, p('End.')]);
    const was = (await body()).at(-2);
    await track(true);
    await caret('First one.');
    await K('Delete');
    await type('new words');
    await all(true);
    await track(false);
    const b = await body();
    assert.equal(b.at(-2), was, JSON.stringify(b));
    assert.ok(b.some((l) => l.includes('new words')) && !b.some((l) => l.startsWith('equation')), JSON.stringify(b));
  }
});
await done();
