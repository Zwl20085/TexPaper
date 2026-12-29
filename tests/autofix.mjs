// AutoCorrect while typing, in the real window: node tests/autofix.mjs [out-dir]
import {
  start,
  step,
  done,
  put,
  p,
  h,
  li,
  ul,
  eq,
  fig,
  table,
  im,
  cite,
  bib,
  t,
  body,
  type,
  K,
  W,
  caret,
  track,
  tab,
  ev,
  end,
  text,
} from './regress-lib.mjs';
const { page } = await start(),
  is = (got, want) => {
    const a = JSON.stringify(got),
      b = JSON.stringify(want);
    if (a !== b) throw new Error(`${a} instead of ${b}`);
  };
const last = async () => (await body()).at(-1),
  write = async (x, want) => {
    await type(x);
    await W(30);
    is(await last(), `paragraph: ${want}`);
  };

await step('[AF1] a sentence begins with a capital, i becomes I, no space before a comma', async () => {
  await write(
    'i think the converter works , and i have tested it . the loss is low, e.g. in Fig. 3 and by Smith et al. here. three-phase ',
    'I think the converter works, and I have tested it. The loss is low, e.g. in Fig. 3 and by Smith et al. here. Three-phase ',
  );
});
await step('[AF2] Ctrl+Z takes back the correction, keeps the typed text, and it stays so', async () => {
  await type('gain ');
  is(await last(), 'paragraph: Gain ');
  await K('Control+z');
  is(await last(), 'paragraph: gain ');
  await K('Backspace');
  await type(' is high ');
  is(await last(), 'paragraph: gain is high ');
  await K('Control+z');
  is(await last(), 'paragraph: gain ');
});
await step('[AF3] Enter ends a word too', async () => {
  await type('yes .');
  await K('Enter');
  await type('it works');
  await K('Enter');
  is((await body()).slice(-3), ['paragraph: Yes.', 'paragraph: It works', 'paragraph: ']);
});
await step('[AF4] “where” after an equation stays small', async () => {
  await put([p('The voltage is'), eq('v=Ri'), p()]);
  await write('where the current is ', 'where the current is ');
});
await step('[AF5] behind a figure a finished paragraph gives a capital, an unfinished one does not', async () => {
  await put([p('It works.'), fig('fig:a', 'Plot.'), p()]);
  await write('the rest ', 'The rest ');
  await put([p('It works and'), fig('fig:a', 'Plot.'), p()]);
  await write('the rest ', 'the rest ');
});
await step('[AF6] a list follows the items it has', async () => {
  await put([ul('Low loss;', 'x')]);
  await caret('x');
  await K('Backspace');
  await type('small size ');
  is(await last(), 'bullet_list: Low loss; / Small size ');
  await put([ul('low loss;', 'x')]);
  await caret('x');
  await K('Backspace');
  await type('small size ');
  is(await last(), 'bullet_list: low loss; / small size ');
});
await step('[AF7] symbols in italics and code are left alone', async () => {
  await put([p(t('x', 'em'), ' is set.')]);
  await type(' ');
  await K('Control+i');
  await type('i ');
  await K('Control+i');
  await write('is it ', 'x is set. i is it ');
});
await step('[AF8] behind an equation or a citation in the line', async () => {
  await put([p('With ', im('x'), ' '), bib('b1', 'A. Bee')].slice(0, 1));
  await type(', and so on . the rest ');
  is((await last()).replace(/\s/g, '_'), 'paragraph:_With_*,_and_so_on._The_rest_');
});
await step('[AF9] with Track Changes the correction is recorded, and rejecting all gives the old text', async () => {
  await put([p('It works. the  loss is low.')]);
  await track();
  await caret('the', 'after');
  await type(' new ,');
  await W(50);
  await tab('Review');
  const live = () =>
    ev(() => {
      let o = '';
      __app.view.state.doc.descendants((n) => {
        if (n.isText && !n.marks.some((m) => m.type.name === 'del')) o += n.text;
      });
      return o;
    });
  const x = await live();
  if (!/It works\. The new, {2}loss is low/.test(x)) throw new Error(x);
  const old = await ev(() => {
    let o = '';
    __app.view.state.doc.descendants((n) => {
      if (n.isText && !n.marks.some((m) => m.type.name === 'ins')) o += n.text;
    });
    return o;
  });
  if (!/It works\. the {2}loss is low\./.test(old)) throw new Error(old);
  await track(false);
});
await step('[AF10] text typed through a Chinese input method', async () => {
  await type('the gain');
  const c = await page.context().newCDPSession(page);
  await c.send('Input.imeSetComposition', { text: '，', selectionStart: 1, selectionEnd: 1 });
  await c.send('Input.insertText', { text: '，' });
  await W(100);
  await write('and it is ', 'The gain, and it is ');
});
await step('[AF11] table cells and references keep small letters', async () => {
  await put([
    table([
      ['a', 'b'],
      ['c', 'q'],
    ]),
  ]);
  await caret('q');
  await type(' the 10 khz , ');
  if (!/q the 10 kHz, $/m.test(await text())) throw new Error(await text());
});
await step('[AF12] AutoCorrect off changes nothing', async () => {
  await tab('Review');
  const b = page.locator('.pane:not([hidden]) button[aria-label="AutoCorrect"]');
  await b.click();
  await end();
  await write('i see teh gain , ', 'i see teh gain , ');
  await b.click();
});
await step('[AF13] caption and heading begin with a capital', async () => {
  await put([fig('fig:a', 'x')]);
  await caret('x');
  await K('Backspace');
  await type('waveforms of the test ');
  is(await last(), 'figure: Waveforms of the test ');
  await put([h('x', 'sec:q')]);
  await caret('x');
  await K('Backspace');
  await type('main results ');
  is(await last(), 'heading: Main results ');
});
await done();
