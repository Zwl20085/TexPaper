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
await done();
