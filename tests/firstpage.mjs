// The first page as Word sets it: the footnote at the foot of the left column, with nothing under it. node tests/firstpage.mjs [out-dir]
import path from 'node:path';
import { serve, launch, built } from './e2e.mjs';
const out = process.argv[2] || '.',
  s = serve();
const { browser, page, errors } = await launch(s.url);
page.setDefaultTimeout(6000);
await built(page);
let failed = 0;
const ok = (n, v, x = '') => {
  if (!v) failed++;
  console.log(`${v ? 'ok  ' : 'FAIL'} ${n}${v ? '' : ` → ${JSON.stringify(x)}`}`);
};
const W = (t) => page.waitForTimeout(t),
  ev = (f, a) => page.evaluate(f, a);
/** Places in points on the first sheet; `hit` is what lies over the footnote or below the text block. */
const look = () =>
  ev(() => {
    const d = __app.view.dom,
      css = getComputedStyle(d.parentElement),
      w = parseFloat(css.getPropertyValue('--w')),
      R = d.getBoundingClientRect(),
      k = R.width / w,
      end = parseFloat(css.getPropertyValue('--mt')) + parseFloat(css.getPropertyValue('--h'));
    const box = (r) => ({
        l: (r.left - R.left) / k,
        r: (r.right - R.left) / k,
        t: (r.top - R.top) / k,
        b: (r.bottom - R.top) / k,
      }),
      f = box(d.querySelector('.pf-thanks').getBoundingClientRect()),
      hit = [],
      empty = d.parentElement.classList.contains('nofoot');
    for (const e of d.querySelectorAll(':scope > :not(.pf-thanks, .fp)'))
      for (const [n, r0] of [...e.querySelectorAll('img, .mb, td')]
        .map((x) => [x, x.getBoundingClientRect()])
        .concat(
          [
            ...(() => {
              const l = [],
                t = document.createTreeWalker(e, 4),
                g = document.createRange();
              while (t.nextNode()) {
                g.selectNodeContents(t.currentNode);
                l.push(...g.getClientRects());
              }
              return l;
            })(),
          ].map((r) => [e, r]),
        )) {
        const r = box(r0);
        if (
          r.b - r.t > 0.5 &&
          r.r - r.l > 0.5 &&
          r.t < end + 40 &&
          (r.b > end + 3 || (!empty && r.b > f.t + 3 && r.l < f.r - 1))
        )
          hit.push(`${n.className || n.tagName} ${e.textContent.slice(0, 20)} ${Math.round(r.t)}-${Math.round(r.b)}`);
      }
    const wide = [...d.querySelectorAll('.fig.wide, .tb[data-wide=true]')].map((e) => box(e.getBoundingClientRect()));
    return {
      f,
      end,
      w,
      hit: hit.slice(0, 4),
      wide,
      abs: box(d.querySelector('.pf-abstract').getBoundingClientRect()),
      aut: box(d.querySelector('.pf-authors').getBoundingClientRect()),
      pages:
        (R.height / k + 16) /
        (2 * parseFloat(css.getPropertyValue('--mt')) + parseFloat(css.getPropertyValue('--h')) + 16),
    };
  });
const placed = async (n) => {
  await W(450);
  const r = await look();
  ok(`${n}: footnote ends the left column`, Math.abs(r.f.b - r.end) < 1 && r.f.l < 50 && r.f.r < r.w / 2, r);
  ok(`${n}: nothing lies over it`, !r.hit.length, r.hit);
  return r;
};
const set = (f, a) =>
  ev(
    ([f, a]) => {
      const S = __app.schema,
        N = S.nodes,
        d = __app.view.state.doc,
        p = (t) => N.paragraph.create(null, t ? S.text(t) : null);
      __app.setDoc(
        (0, eval)(f)({ S, N, d, p, kids: [...d.children], doc: (k, l) => N.doc.create({ ...d.attrs, ...l }, k), a }),
      );
    },
    [f.toString(), a],
  );
const caret = (kind, end = true) =>
  ev(
    ([kind, end]) => {
      const v = __app.view;
      let p = -1;
      v.state.doc.descendants((n, pos) => {
        if (p < 0 && n.type.name === kind) p = end ? pos + n.nodeSize - (kind === 'thanks' ? 2 : 1) : pos + 1;
      });
      const Sel = Object.getPrototypeOf(v.state.selection.constructor);
      v.dispatch(v.state.tr.setSelection(Sel.near(v.state.doc.resolve(p), end ? -1 : 1)));
      v.focus();
    },
    [kind, end],
  );
const LONG =
  'The converter is used in many chargers and it has a high gain with low loss, which is why it is studied here. ';

let a = await placed('sample');
ok('the abstract follows the authors at the distance of the Word file', Math.abs(a.abs.t - a.aut.b - 8) < 0.5, a);
const tex = () => ev(() => __app.toLatex(__app.view.state.doc).tex),
  t0 = await tex();
await caret('thanks');
await page.keyboard.type(
  ' This work was supported by a grant with a very long name that needs another line in this column.',
);
let b = await placed('longer footnote');
ok('it grows upwards', b.f.t < a.f.t - 9, [a.f, b.f]);
await page.keyboard.press('Enter');
await page.keyboard.type('Another author is with Example University.');
await placed('third paragraph');
for (let i = 0; i < 9; i++) await page.keyboard.press('Control+z');
await W(200);
ok('undo gives the paper back', (await tex()) === t0);
const p = await ev(() => {
  const r = document.querySelector('.pf-thanks p').getBoundingClientRect();
  return [r.left + 60, r.top + 4];
});
await page.mouse.click(...p);
ok('a click puts the cursor in it', (await ev(() => __app.view.state.selection.$from.node(1).type.name)) === 'thanks');
await caret('authors');
await page.keyboard.press('Enter');
ok(
  'Enter behind the authors goes to the abstract',
  (await ev(() => __app.view.state.selection.$from.parent.type.name)) === 'abstract',
);
await page.keyboard.press('Control+Home');
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
ok(
  'arrow down from the title reaches the text under the authors',
  (await ev(() => __app.view.state.selection.$from.node(1).type.name)) === 'abstract',
  await ev(() => __app.view.state.selection.$from.node(1).type.name),
);
await page.keyboard.press('ArrowUp');
ok(
  'and arrow up goes back to the authors',
  (await ev(() => __app.view.state.selection.$from.node(1).type.name)) === 'authors',
  await ev(() => __app.view.state.selection.$from.node(1).type.name),
);

await set(({ kids, p, doc, a }) => {
  kids.splice(6, 0, ...Array.from({ length: 30 }, () => p(a.repeat(4))));
  return doc(kids);
}, LONG);
a = await placed('three pages');
ok('it has several pages', a.pages > 2, a.pages);
await page.screenshot({ path: path.join(out, 'first-long.png') });
await ev(() => {
  document.querySelector('.page').style.zoom = '1.3';
});
await placed('zoomed');
await ev(() => {
  document.querySelector('.page').style.zoom = '1';
});
await set(({ kids, doc }) => doc(kids, { layout: { paper: 'a4' } }));
await placed('A4');
await set(({ kids, doc }) => doc(kids, { layout: {} }));
// Two-column blocks start the columns anew.
const wide = (at) =>
  set(({ kids, N, S, doc, a }) => {
    const f = kids.find((k) => k.type.name === 'table_block');
    kids = kids.filter((k) => k.type.name !== 'table_block' && !k.attrs.wide);
    kids.splice(a, 0, f.type.create({ ...f.attrs, wide: true }, f.content));
    return doc(kids);
  }, at);
for (const at of [6, 7, 8, 9, 10, 11, 12, 14]) {
  await wide(at);
  const r = await placed(`two-column table as block ${at}`);
  if (at === 7) {
    ok('the table stays on page one', r.wide[0].b < r.end, r.wide);
    await page.screenshot({ path: path.join(out, 'first-wide.png') });
  }
}
await wide(7);
await placed('table on page one again');
await caret('abstract');
for (let i = 0; i < 3; i++) await page.keyboard.insertText(LONG.repeat(3));
await placed('table pushed down by typing');
await page.keyboard.press('Control+a');
await W(50);
// A nomenclature that is longer than what is left of the column goes on in the next.
await set(({ kids, N, p, doc }) => {
  const c = (t) => N.table_cell.create(null, [p(t)]);
  kids.splice(
    5,
    0,
    N.nomenclature.create(null, [
      N.table.create(
        null,
        Array.from({ length: 50 }, (_, i) =>
          N.table_row.create(null, [
            c(i === 5 ? 'LongSymbol' : `S${i}`),
            c(
              `Meaning number ${i}${i % 7 === 3 ? ' with a longer text that goes on to a second line of the column' : ''}`,
            ),
          ]),
        ),
      ),
    ]),
  );
  return doc(kids);
});
a = await placed('long nomenclature');
ok(
  'its rows fill both columns',
  await ev((x) => {
    const R = __app.view.dom.getBoundingClientRect(),
      k = R.width / 612,
      r = [...document.querySelectorAll('.nom tr')].map((e) => e.getBoundingClientRect());
    const left = r.filter((q) => (q.left - R.left) / k < 100);
    return left.length < 50 && left.length > 5 && x - (Math.max(...left.map((q) => q.bottom)) - R.top) / k < 26;
  }, a.f.t),
);
await page.screenshot({ path: path.join(out, 'first-nom.png') });
// Clicking: every part of the footnote and the empty paper around it leads into it, whatever the text beside it is.
const where = () =>
  ev(() => {
    const s = __app.view.state.selection;
    return [
      s.$anchor.depth ? s.$anchor.node(1).type.name : '-',
      s.$head.depth ? s.$head.node(1).type.name : '-',
      s.$head.parentOffset,
      s.anchor,
      s.head,
    ];
  });
const foot = () =>
  ev(() => {
    document.querySelector('.canvas').scrollTop = 1e5;
    const f = document.querySelector('.pf-thanks');
    f.scrollIntoView({ block: 'center' });
    const r = f.getBoundingClientRect(),
      l = f.lastElementChild.getBoundingClientRect(),
      d = __app.view.dom.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, y: l.bottom - 5, paper: d.left };
  });
const clicks = async (n) => {
  await W(350);
  const f = await foot(),
    bad = [];
  for (const [x, y] of [
    [f.l + 40, f.y],
    [f.l + 200, f.y],
    [f.r - 4, f.y],
    [f.l + 90, f.t + 2],
    [f.l + 90, f.b + 12],
    [f.l - 15, f.y],
    [f.r - 90, (f.t + f.b) / 2],
  ]) {
    await caret('abstract');
    await page.mouse.click(x, y);
    await W(20);
    const w = await where();
    if (w[1] !== 'thanks') bad.push([Math.round(x - f.l), Math.round(y - f.t), w]);
  }
  ok(`${n}: clicks reach the footnote`, !bad.length, bad);
};
const put = (kind) =>
  set(
    ({ N, S, p, doc, a, kids }) => {
      window.K0 ??= kids
        .filter((k) => k.type.name !== 'nomenclature' && !k.attrs.wide)
        .map((k) => (k.type.name === 'abstract' ? N.abstract.create(null, S.text(a[1])) : k));
      kids = [...K0];
      kids[2] = N.thanks.create(
        null,
        a[0] === 'empty'
          ? p()
          : [p('Manuscript received today. '.repeat(3)), p('The authors are with a university. '.repeat(3))],
      );
      const li = Array.from({ length: 12 }, () => N.list_item.create(null, p(a[1].repeat(6))));
      kids.splice(
        6,
        0,
        ...(a[0] === 'numbered'
          ? [N.ordered_list.create(null, li)]
          : a[0] === 'bullets'
            ? [N.bullet_list.create(null, li)]
            : a[0] === 'long'
              ? Array.from({ length: 14 }, () => p(a[1].repeat(5)))
              : []),
      );
      return doc(kids);
    },
    [kind, LONG],
  );
for (const kind of ['numbered', 'bullets', 'long', 'short', 'empty']) {
  await put(kind);
  await clicks(kind);
}
await put('numbered');
for (const z of ['0.6', '1.5']) {
  await ev((z) => {
    document.querySelector('.page').style.zoom = z;
  }, z);
  await clicks(`zoom ${z}`);
}
await ev(() => {
  document.querySelector('.page').style.zoom = '1';
});
await W(300);
{
  const f = await foot(),
    drag = async (x, y, x2, y2) => {
      await caret('abstract');
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x2, y2, { steps: 8 });
      await page.mouse.up();
      await W(90);
      return where();
    };
  let w;
  for (const [n, x, y] of [
    ['left', f.l - 20, f.y],
    ['right', f.r + 6, f.y],
    ['down', f.l + 200, f.b + 20],
  ]) {
    w = await drag(f.l + 100, f.y, x, y);
    ok(
      `dragging out of the footnote to the ${n} stays in it`,
      w[0] === 'thanks' && w[1] === 'thanks' && w[3] !== w[4],
      w,
    );
  }
  w = await drag(f.l + 100, f.b + 12, f.l + 220, f.y);
  ok('a drag that starts beside it selects in it', w[0] === 'thanks' && w[1] === 'thanks' && w[3] !== w[4], w);
  w = await drag(f.l + 100, f.y, f.l + 100, f.t - 80);
  ok('a drag into the text above selects there', w[1] === 'ordered_list', w);
  await page.mouse.dblclick(f.l + 60, f.y);
  await W(40);
  w = await where();
  ok('two clicks select a word', w[1] === 'thanks' && w[4] - w[3] > 2 && w[4] - w[3] < 15, w);
}
await put('long');
await W(400);
await ev(() => {
  document.querySelector('.canvas').scrollTop = 0;
});
{
  const q = await ev(() => {
    const r = document.querySelector('.doc').getBoundingClientRect();
    return [r.left + 15, r.top + 1056 + 21 + 300];
  });
  await ev(() => {
    document.querySelector('.canvas').scrollTop = 900;
  });
  await page.mouse.click(q[0], q[1] - 900);
  ok('the margin of page two does not lead to it', (await where())[1] !== 'thanks', await where());
}
await set(({ kids, N, p, doc }) => {
  kids = [...K0];
  kids[2] = N.thanks.create(null, p());
  return doc(kids);
});
await W(400);
a = await look();
ok('an empty footnote takes no room from the text', a.f.t >= a.end - 1 && a.f.b < a.end + 24, a.f);
ok('and the text stays inside the page', !a.hit.length, a.hit);
await caret('thanks');
await page.keyboard.type('Manuscript received.');
await placed('first words in an empty footnote');
await page.click('.tab:text-is("View")');
await page.click('.pane:not([hidden]) button[aria-label="One column"]');
await W(200);
const under = async (n, pg = page) => {
  await pg.waitForTimeout(200);
  const r = await pg.evaluate(() => {
    const d = __app.view.dom,
      q = (e) => e.getBoundingClientRect(),
      f = q(d.querySelector('.pf-thanks')),
      o = [...d.querySelectorAll(':scope > :not(.pf-thanks, .fp)')].map(q);
    return {
      top: f.top,
      end: Math.max(...o.map((r) => r.bottom)),
      gap: q(d.querySelector('.pf-abstract')).top - q(d.querySelector('.pf-authors')).bottom,
      low: q(d).bottom - f.bottom,
    };
  });
  ok(`${n}: the footnote stands below the text, inside the paper`, r.top > r.end && r.low > 20, r);
  ok(`${n}: the abstract follows the authors`, r.gap < 30, r);
};
await under('one column');
await caret('thanks');
await page.keyboard.type(' It gets longer and longer.'.repeat(12));
await under('one column, longer footnote');
await ev(() => {
  document.querySelector('.page').style.zoom = '1.3';
});
await under('one column, zoomed');
await ev(() => {
  document.querySelector('.page').style.zoom = '1';
});
await page.click('.pane:not([hidden]) button[aria-label="Two columns"]');
await placed('back in two columns');
// Safari and Firefox know no column-wrap: the one-column view is all they have. Phone width, a stored paper and a new one.
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  const f = CSS.supports.bind(CSS);
  CSS.supports = (...a) => (a[0] === 'column-wrap' ? false : f(...a));
});
const ph = await ctx.newPage();
ph.on('pageerror', (e) => errors.push(e.message));
await ph.goto(s.url);
await ph.waitForSelector('body[data-ready]');
await under('phone', ph);
await ph.screenshot({ path: path.join(out, 'first-phone.png') });
await ph.waitForTimeout(900);
await ph.reload();
await ph.waitForSelector('body[data-ready]');
await under('phone, stored paper', ph);
await ph.evaluate(() => {
  const S = __app.schema,
    N = S.nodes;
  __app.setDoc(
    N.doc.create(null, [
      N.title.create(),
      N.authors.create(),
      N.thanks.create(null, N.paragraph.create()),
      N.abstract.create(),
      N.keywords.create(),
      N.paragraph.create(),
      N.bibliography.create(),
    ]),
  );
});
await under('phone, empty paper', ph);
await ph.screenshot({ path: path.join(out, 'first-empty.png') });
ok('no page errors', !errors.filter((e) => !/Compilation failed/.test(e)).length, errors.slice(0, 3));
await browser.close();
s.close();
process.exit(failed ? 1 : 0);
