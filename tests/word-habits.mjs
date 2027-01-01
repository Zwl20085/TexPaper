// Everyday habits from Word in the real window: node tests/word-habits.mjs [out-dir]

import { fileDo } from './file-menu.mjs';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { serve, launch, built, b64 } from './e2e.mjs';
const s = serve(),
  out = process.argv[2] || '.';
const { browser, page, errors } = await launch(s.url);
page.setDefaultTimeout(6000);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
await page
  .context()
  .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: s.url })
  .catch(() => {});
const wait = (ms = 80) => page.waitForTimeout(ms),
  K = (...k) => k.reduce((p, x) => p.then(() => page.keyboard.press(x)), Promise.resolve()),
  type = (t) => page.keyboard.type(t);
/** A fresh paper with these blocks: 'text' or ['heading', level, text]. */
const paper = async (...b) => {
  await page.evaluate(async (b) => {
    const S = __app.schema,
      N = S.nodes,
      v = __app.view,
      d = v.state.doc,
      k = [];
    d.forEach((n, _p, i) => {
      if (i < 5) k.push(n);
    });
    let i = 0;
    for (const x of b)
      k.push(
        Array.isArray(x)
          ? N.heading.create({ level: x[1], id: 'h' + i++, style: 'num' }, x[2] ? S.text(x[2]) : null)
          : N.paragraph.create(null, x ? S.text(x) : null),
      );
    k.push(N.bibliography.create());
    await __app.setDoc(N.doc.create({ journal: 'IEEE TRANSACTIONS ON POWER ELECTRONICS', issue: 'VOL. 1' }, k));
  }, b);
  await wait();
};
const caret = (t, end = true, sel = '') =>
  page.evaluate(
    ([t, end, sel]) => {
      const v = __app.view;
      let p = -1;
      let f = 0;
      v.state.doc.forEach((n, o, i) => {
        if (i < 5) f = o + n.nodeSize;
      });
      v.state.doc.descendants((n, pos) => {
        if (p < 0 && pos >= f && n.isTextblock && n.textContent.includes(t))
          p = pos + 1 + n.textContent.indexOf(t) + (end ? t.length : 0);
      });
      const Sel = Object.getPrototypeOf(v.state.selection.constructor),
        near = (q) => Sel.near(v.state.doc.resolve(q));
      const a = near(p);
      const T = a.constructor;
      v.dispatch(v.state.tr.setSelection(sel ? T.create(v.state.doc, p, p + sel.length) : a));
      v.focus();
    },
    [t, end, sel],
  );
const shape = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.forEach((n, _p, i) => {
      if (i > 4 && n.type.name !== 'bibliography')
        o.push(
          (n.type.name === 'heading'
            ? `H${n.attrs.level}:`
            : n.type.name === 'paragraph'
              ? 'p:'
              : n.type.name + ':' + (n.attrs.latex ?? '')) + n.textContent,
        );
    });
    return o;
  });
const nums = () => page.$$eval('.hd', (e) => e.map((x) => x.dataset.num + x.textContent));
const done = async () => {
  await page.waitForTimeout(700);
  await page.waitForFunction(() => !/Building/.test(document.querySelector('.build').textContent));
  return page.textContent('.build');
};

// Spaces and empty lines reach the PDF, a saved file and Word.
await paper(['h', 1, 'Intro'], 'First paragraph here', 'Last');
await caret('First');
await type('     ');
await caret('paragraph here');
await K('Enter', 'Enter', 'Enter');
await type('Next');
ok(
  'empty lines in the paper',
  (await shape()).join('|') === 'H1:Intro|p:First      paragraph here|p:|p:|p:Next|p:Last',
  await shape(),
);
const tex = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);
ok(
  'and in LaTeX',
  (tex.match(/^\\emptyline$/gm) ?? []).length === 2 && /\\ \\ \\ \\ \\ paragraph/.test(tex),
  tex.slice(-500),
);
ok('it builds', /built in/.test(await done()), await page.textContent('.build'));
writeFileSync(path.join(out, 'spaces.pdf'), await b64(page, '(async()=>__app.build.pdf)()'));
const before = await shape();
await page.evaluate((t) => __app.open(new File([t], 'a.tex')), tex);
await wait(400);
ok('and after opening again', JSON.stringify(await shape()) === JSON.stringify(before), await shape());

// Enter in headings, as in Word.
await paper(['h', 1, 'Intro'], ['h', 2, 'Converter'], 'Text');
await caret('Converter');
await K('Enter');
await type('Inverter');
ok('Enter after A. gives B.', (await nums()).join('|') === 'I. Intro|A. Converter|B. Inverter', await nums());
await K('Enter', 'Enter');
await type('body');
ok(
  'Enter twice goes back to text',
  (await shape()).join('|') === 'H1:Intro|H2:Converter|H2:Inverter|p:body|p:Text',
  await shape(),
);
await caret('Converter', false);
await K('Enter');
ok(
  'Enter before the title pushes it to the next letter',
  (await nums()).join('|') === 'I. Intro|A. |B. Converter|C. Inverter',
  await nums(),
);
await caret('Intro');
await K('Enter');
await type('x');
ok('after a section comes text', (await shape())[1] === 'p:x', await shape());
await paper(['h', 1, 'Intro'], 'x');
await caret('x');
await K('Enter');
await type('II. Topology');
await K('Enter');
await type('A. Boost');
await K('Enter', 'Enter');
await type('1) Mode one');
ok(
  'typed numbers make headings',
  (await nums()).join('|') === 'I. Intro|II. Topology|A. Boost|1) Mode one' ||
    (await nums()).join('|') === 'I. Intro|II. Topology|A. Boost',
  [await nums(), await shape()],
);

// Page break, tab, no-break space.
await paper(['h', 1, 'Intro'], 'Before after');
await caret('Before');
await K('Tab');
await type('x');
await K('Control+Enter');
ok(
  'Ctrl+Enter breaks the page',
  (await shape()).join('|') === 'H1:Intro|p:Before\u2003x|raw_block:\\clearpage|p: after',
  await shape(),
);
ok('break builds two pages', /^2 pages/.test(await done()), await page.textContent('.build'));

// AutoCorrect and spelling.
await paper(['h', 1, 'Intro'], 'x');
await caret('x');
await type(' teh Teh voltge MOSFET GaN and iductance of teh. Fig');
ok(
  'slips are corrected',
  /x the The voltage MOSFET GaN and iductance of the\. Fig/.test((await shape())[1]),
  await shape(),
);
await page.waitForTimeout(1500);
ok(
  'a red line under what is left',
  (await page.$$eval('.typo', (e) => e.map((x) => x.textContent))).join() === 'iductance',
  await page.$$eval('.typo', (e) => e.map((x) => x.textContent)),
);
await page.click('.typo', { button: 'right' });
await page.waitForSelector('.ctx .strong');
ok('right click suggests', (await page.textContent('.ctx .strong')) === 'inductance', await page.textContent('.ctx'));
await page.click('.ctx .strong');
await wait(700);
ok('and corrects', /and inductance of/.test((await shape())[1]) && !(await page.$('.typo')), await shape());
await caret('of the');
await type(' zvsing thing');
await wait(1200);
await page.click('.typo', { button: 'right' });
await page.click('.ctx button:has-text("Add to dictionary")');
await wait(500);
ok('a learned word loses its line', !(await page.$('.typo')));

// Headings: Tab and Shift+Tab change the level, typed numbers are taken away. Home reaches the large first letter.
await paper(['h', 1, 'Intro'], 'Body text here', ['h', 2, 'Converter']);
await caret('Converter');
await K('Home');
await K('Tab');
ok('Tab moves a heading down', /^h3/i.test((await shape())[2]), await shape());
await K('Shift+Tab');
await K('Shift+Tab');
await K('Shift+Tab');
ok('Shift+Tab moves it up, and stops', /^h1/i.test((await shape())[2]), await shape());
await paper(['h', 1, 'Intro'], 'Body', ['h', 2, 'One']);
await caret('One');
await K('Enter');
await type('1) Mode');
await K('Enter');
await type('B. Next');
ok(
  'typed numbers in a heading',
  /^h3.*Mode/i.test((await shape())[3]) &&
    /^h2.*Next/i.test((await shape())[4]) &&
    !/1\)|B\./.test((await shape()).join()),
  await shape(),
);
await paper(['h', 1, 'Intro'], 'make words here');
await caret('make words');
await K('Home');
await type('We ');
ok('Home goes before the large first letter', /p:We make words/.test((await shape())[1]), await shape());

// The first right click after a scroll keeps its menu.
await page.reload();
await page.waitForSelector('body[data-ready]');
await fileDo(page, 'Open the sample paper');
await page.click('.doc p:has-text("Double-click")', { button: 'right' });
await wait(300);
ok('first right click', !!(await page.$('.menu.ctx')));
await page.keyboard.press('Escape');

await paper(['h', 1, 'Intro'], 'Body', '');
await K('Control+End');
await caret('Body');
await K('Enter');
await type('A. Smith proposed a converter. It works');
ok(
  'an author initial stays text',
  /p:A\. Smith proposed a converter\. It works/.test((await shape()).join('|')),
  await shape(),
);
await paper(['h', 1, 'Intro'], 'Body');
await caret('Body');
await K('Enter');
await type('A. Boost Stage');
await K('Enter');
await K('Enter');
await type('C. Lee did too.');
await K('Enter');
await type('Next');
ok(
  'A. makes a heading, C. Lee does not',
  /h2:Boost Stage\|p:C\. Lee did too\.\|p:Next/i.test((await shape()).join('|')),
  await shape(),
);

await paper(['h', 1, 'Intro'], 'Body');
await caret('Body');
await K('Enter');
await type('A. ');
await K('Backspace');
await type('Smith wrote');
ok('Backspace gives the typed "A. " back', /p:A\. ?Smith wrote/.test((await shape()).join('|')), await shape());
await paper(
  ['h', 1, 'Intro'],
  'The topologies unipolar overmodulation precharge transconductances photolithography varistors varactor triac creepage dynamometer ungapped stackup snubberless postprocessing preregulator at https://example.com/abcd/efgh and www.example.org/qwrt but recieved reciever unecessary teh subsequant nonexistant ocurred.',
);
await wait(1500);
ok(
  'words of the field are known, slips are not',
  (await page.$$eval('.typo', (x) => x.map((y) => y.textContent).join())) ===
    'recieved,reciever,unecessary,teh,subsequant,nonexistant,ocurred',
  await page.$$eval('.typo', (x) => x.map((y) => y.textContent).join()),
);

// A file that cannot be written: say so, keep it as the paper's file, download nothing unasked.
await page.evaluate(() => {
  window.tries = 0;
  window.picks = 0;
  window.showSaveFilePicker = async () => {
    picks++;
    return {
      name: 'mine.texpaper',
      getFile: async () => ({ lastModified: 0 }),
      createWritable: async () => {
        if (++tries === 2) throw new DOMException('locked', 'NoModificationAllowedError');
        return { write: async () => {}, close: async () => {} };
      },
    };
  };
});
let loads = 0;
page.on('download', () => loads++);
const said = async () => {
  await wait(500);
  return page.textContent('.toast');
};
await K('Control+s');
ok('saved', /Saved to mine/.test(await said()));
await K('Control+s');
ok('a locked file is reported', /Not saved: mine\.texpaper still holds/.test(await said()) && !loads, await said());
await page.click('.toast button:has-text("Try again")');
ok('and tried again', /Saved to mine/.test(await said()) && (await page.evaluate(() => picks === 1 && tries === 3)));

// Figures, tables and captions within reach.
await paper(['h', 1, 'Intro'], 'See here');
await caret('See');
await page.click('.tab:has-text("Home")');
await page.click('.pane:not([hidden]) button[aria-label="Table"]');
await page.click('.tgrid button[aria-label="2 rows, 3 columns"]');
await type('Ratings');
ok(
  'Home inserts a table, cursor in its caption',
  await page.evaluate(() => {
    const f = __app.view.state.selection.$from;
    return f.parent.type.name === 'caption' && f.parent.textContent === 'Ratings';
  }),
);
await page.click('.tab:has-text("Table")');
await page.click('.pane:not([hidden]) button[aria-label="Copy reference"]');
await wait(300);
await caret('See');
await type(' ');
await K('Control+v');
await wait(300);
ok(
  'copied reference is live',
  await page.evaluate(() => {
    let r = '';
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'crossref') r = n.attrs.target;
    });
    let id = '';
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'table_block') id = n.attrs.id;
    });
    return !!r && r === id;
  }),
  await shape(),
);
await page.click('.tab:has-text("Home")');
await page.click('.pane:not([hidden]) button[aria-label="Caption"]');
await type(' two');
ok(
  'Caption goes to the table next to the cursor',
  await page.evaluate(() => __app.view.state.doc.textContent.includes('Ratings two')),
);
await paper(['h', 1, 'Intro'], 'Alone here');
await caret('Alone');
await page.click('.pane:not([hidden]) button[aria-label="Caption"]');
await page.click('.toast button:has-text("Table 3")');
await wait(200);
ok('Caption without a figure offers one', !!(await page.$('.doc table')));
await page.click('.doc p:has-text("Alone")', { button: 'right' });
await page.click('.ctx button:has-text("Insert table")');
ok('table grid from the right click', await page.isVisible('.tgrid'));
await page.keyboard.press('Escape');

// Menu: clipboard.
await paper(['h', 1, 'Intro'], 'Copy this word');
await caret('this', false, 'this');
const box = await page.evaluate(() => {
  const c = __app.view.coordsAtPos(__app.view.state.selection.from + 1);
  return [c.left, (c.top + c.bottom) / 2];
});
await page.mouse.click(...box, { button: 'right' });
await page.click('.ctx button:has-text("Copy")');
await caret('word');
const b2 = await page.evaluate(() => {
  const c = __app.view.coordsAtPos(__app.view.state.selection.from);
  return [c.left - 2, (c.top + c.bottom) / 2];
});
await page.mouse.click(...b2, { button: 'right' });
await page.click('.ctx button[aria-label^="Paste, keep"]');
await wait(400);
ok('copy and paste from the menu', /this/.test((await shape())[1].replace('Copy this', '')), [
  await shape(),
  (await page.$('.toast')) && (await page.textContent('.toast')),
]);
await page.evaluate(() =>
  navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob(['<p><b>bold</b> <span style="font-variant:small-caps">caps</span></p>'], {
        type: 'text/html',
      }),
      'text/plain': new Blob(['bold caps'], { type: 'text/plain' }),
    }),
  ]),
);
const marks = () =>
  page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'authors') return false;
      if (n.isText && n.marks.length) o.push(n.text + ':' + n.marks.map((m) => m.type.name));
    });
    return o.join('|');
  });
for (const [label, want] of [
  ['Merge', 'bold:strong'],
  ['Keep text only', ''],
  ['Paste, keep', 'bold:strong|caps:smallcaps'],
]) {
  await paper(['h', 1, 'Intro'], 'Here');
  await caret('Here');
  await page.click('.doc p:has-text("Here")', { button: 'right' });
  await page.click(`.ctx button[aria-label^="${label}"]`);
  await wait(400);
  ok(`paste: ${label}`, (await marks()) === want, [await marks(), await shape()]);
}
await page.keyboard.press('Escape');

// Font window, change case, symbols.
await paper(['h', 1, 'Intro'], 'some words here');
await caret('words', false, 'words');
await K('Control+d');
await page.selectOption('dialog select[aria-label="Font"]', 'sans');
await page.selectOption('dialog select[aria-label="Size"]', '12');
await page.check('dialog label:has-text("All capitals") input');
await page.check('dialog label:has-text("Small capitals") input');
await page.selectOption('dialog select[aria-label="Font color"]', 'C00000');
await page.click('dialog .primary');
await page.waitForFunction(() => !document.querySelector('dialog[open]'));
await wait(500);
ok(
  'font window',
  /^words:.*sans/.test(await marks()) &&
    /smallcaps/.test(await marks()) &&
    !/\ballcaps/.test(await marks()) &&
    /size/.test(await marks()) &&
    /color/.test(await marks()),
  await marks(),
);
await K('Shift+F3');
ok('Shift+F3', /some Words here/.test((await shape())[1]), await shape());
await K('Shift+F3');
ok('again', /some WORDS here/.test((await shape())[1]), await shape());
ok('formats build', /built in/.test(await done()), await page.textContent('.build'));
await caret('here');
await page.click('.tab:has-text("Insert")');
await page.click('.pane:not([hidden]) button[aria-label="Symbol"]');
for (const [t, k] of [
  ['Circled', 12],
  ['For fun', 3],
  ['Units', 10],
]) {
  await page.click(`.symtabs button:has-text("${t}")`);
  await page.dblclick(`.symgrid button >> nth=${k}`);
}
await page.click('dialog button:has-text("Close") >> nth=-1');
ok('symbols go in', /here⑬.+/.test((await shape())[1]), await shape());
ok('symbols build', /built in/.test(await done()), await page.textContent('.build'));
writeFileSync(path.join(out, 'symbols.pdf'), await b64(page, '(async()=>__app.build.pdf)()'));

// Track Changes: one click, no question, nothing over the text.
await paper(['h', 1, 'Intro'], 'Tracked text');
await page.click('.top .pill:has-text("Track Changes")');
await wait(500);
ok(
  'one click starts it',
  !(await page.$('dialog[open]')) && /on/.test(await page.textContent('.top .pill:has-text("Track")')),
);
await caret('Tracked');
await type(' new');
await wait(300);
ok('typed words are marked', (await page.textContent('.doc ins')).trim() === 'new');
ok('nothing pops up', !(await page.$('.chgcard:visible, .popup:visible')));
await page.click('.doc ins', { button: 'right' });
await page.click('.ctx button:has-text("Reject insertion")');
ok('decline from the menu', (await shape())[1] === 'p:Tracked text', await shape());
await page.click('.top .pill:has-text("Track Changes")');
await paper(['h', 1, 'Intro'], 'More text here');
await page.evaluate(() => 0);
await caret('here');
await page.click('.top .pill:has-text("Track Changes")');
await wait(300);
await K('Shift+F3');
await K('Shift+F3');
await K('Shift+F3');
const live = () =>
  page.evaluate(() => {
    let t = '';
    __app.view.state.doc.descendants((n) => {
      if (n.isText && !n.marks.some((m) => m.type.name === 'del')) t += n.text + '|';
    });
    return t;
  });
ok('Shift+F3 while tracking', /here\|/.test(await live()) && !/herehere/i.test(await live()), await live());
await caret('More');
await K('Shift+Enter');
await wait(200);
const brk = () =>
  page.evaluate(async () => {
    const f = new File([__app.toLatex(__app.view.state.doc).tex], 'b.tex');
    return [__app.toLatex(__app.view.state.doc).tex.match(/\\tcbr\{ins\}/) !== null];
  });
ok('a tracked line break is written with its author', (await brk())[0]);
await page.click('.top .pill:has-text("Track Changes")');

// Marks.
ok('marks are on at first', await page.evaluate(() => document.querySelector('.page').classList.contains('marks')));
await K('Control+Shift+8');
ok('Ctrl+Shift+8 hides them', await page.evaluate(() => !document.querySelector('.page').classList.contains('marks')));
await K('Control+Shift+8');

// Journals back and forth.
const look = () =>
  page.evaluate(() => {
    const a = { ...__app.view.state.doc.attrs, layout: { ...__app.view.state.doc.attrs.layout } };
    delete a.layout.own;
    return JSON.stringify(a);
  });
const go = async (id) => {
  await page.click('.tab:has-text("Layout")');
  await page.selectOption('select[aria-label="Journal"]', id);
  await wait(30);
};
const pageNum = (v) => page.selectOption('select[aria-label="Page number"]', v);
for (const first of ['IEEE TRANSACTIONS ON POWER ELECTRONICS', 'My Own Header']) {
  await paper(['h', 1, 'Intro'], 'Text');
  await page.evaluate((j) => __app.view.dispatch(__app.view.state.tr.setDocAttribute('journal', j)), first);
  await page.click('.tab:has-text("Layout")');
  await pageNum('footer');
  const start = await look();
  await go('tie');
  await pageNum('footer');
  const tie = await look();
  for (const j of ['tmech', 'tii', 'tpel', 'tec', 'tte', 'tia', 'tmech']) await go(j);
  await go('tie');
  ok(`back to TIE is exact (${first})`, (await look()) === tie, [await look(), tie]);
  await go('tpel');
  if (first.startsWith('IEEE'))
    ok('the name follows the journal', /POWER ELECTRONICS/.test(await look()), await look());
  await go('');
  ok('back to the start is exact', (await look()) === start, [await look(), start]);
}
const t2 = await page.evaluate(() => __app.toLatex(__app.view.state.doc).tex);
await page.evaluate((t) => __app.open(new File([t], 'b.tex')), t2);
await wait(300);
await go('tie');
ok('memory survives a file', /"pageNum":"footer"/.test(await look()), await look());

// Word export: normal, twice, after an update that removed the file.
const [d1] = await Promise.all([page.waitForEvent('download'), page.click('.top .pill:has-text("Word")')]);
ok('Word file arrives', /\.docx$/.test(d1.suggestedFilename()));
await page.waitForSelector('.toast:has-text("downloads folder")');
const [d2] = await Promise.all([page.waitForEvent('download'), page.click('.toast button:has-text("Save again")')]);
ok('save again', !!d2);
const p2 = await browser.newPage();
await p2.route(/assets\/export-.*\.js/, (r) => r.fulfill({ status: 404, body: 'gone' }));
await p2.goto(s.url);
await p2.waitForSelector('body[data-ready]');
await p2.click('.top .pill:has-text("Word")');
await p2.waitForSelector('dialog[open]');
ok(
  'a missing part is explained',
  /updated/.test(await p2.textContent('dialog[open]')),
  await p2.textContent('dialog[open]'),
);
await p2.unroute(/assets\/export-.*\.js/);
await p2.click('dialog .primary');
await p2.waitForSelector('body[data-ready]');
const [d3] = await Promise.all([p2.waitForEvent('download'), p2.click('.top .pill:has-text("Word")')]);
ok('and works after the reload', !!d3);
await p2.close();
const p3 = await browser.newPage();
await p3.goto(s.url);
await p3.waitForSelector('body[data-ready]');
await p3.waitForTimeout(6000);
await p3.context().setOffline(true);
const [d4] = await Promise.all(
  [p3.waitForEvent('download', { timeout: 15000 }).catch(() => null), p3.click('.top .pill:has-text("Word")')].map(
    (x) => x,
  ),
).catch(() => [null]);
ok('works without a connection once loaded', !!d4);
await p3.context().setOffline(false);
await p3.close();

// Helpers.
await page.click('.tab:has-text("Assist")');
for (const b of ['Writing check', 'Abbreviations', 'Mentions', 'Length', 'Phrases']) {
  await page.click(`button[aria-label="${b}"]`);
  ok(`helper: ${b}`, await page.isVisible('.helper'));
}
await page.click('.helper .x');
await page.click('button[aria-label="Focus"]');
ok('focus hides the ribbon', !(await page.isVisible('.ribbon')));
await K('Escape');
ok('Escape brings it back', await page.isVisible('.ribbon'));
ok('no page errors', !errors.length, errors);
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
