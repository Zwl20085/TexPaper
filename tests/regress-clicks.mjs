// A click puts the cursor where it was clicked, in every kind of text, and opens the box of authors, references and names. node tests/regress-clicks.mjs [part of a name]
import { run } from './cases/run.mjs';
import { BOOK } from './book-sample.mjs';
/** Clicks at the start, the middle and the end of every text, and gives those where the cursor went elsewhere. */
const wrong = async (h, every = 1) => {
  const p = h.page,
    spots = await p.evaluate((every) => {
      const o = [];
      let k = 0;
      __app.view.state.doc.descendants((n, q) => {
        if (!n.isTextblock) return;
        if (!__app.view.nodeDOM(q)?.getClientRects().length || k++ % every) return false;
        const z = n.content.size;
        for (const f of new Set([0, z >> 1, z]))
          if (
            ![n.nodeAt(f), f && n.nodeAt(f - 1)].some(
              (x) => x && /^(citation|crossref|footnote|index_mark)$/.test(x.type.name),
            )
          )
            o.push([
              q + 1 + f,
              `${n.type.name}${n.type.name === 'bio_text' && !z ? ' (empty)' : ''} "${n.textContent.slice(0, 14)}"`,
            ]);
        return false;
      });
      return o;
    }, every),
    bad = [];
  let seen = 0;
  for (const [pos, name] of spots) {
    const r = await p.evaluate(async (pos) => {
      const v = __app.view,
        e = v.domAtPos(pos).node,
        c = document.querySelector('.canvas').getBoundingClientRect();
      (e.nodeType === 1 ? e : e.parentElement).scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = v.coordsAtPos(pos),
        y = (b.top + b.bottom) / 2;
      return b.left > c.left + 8 && b.left < c.right - 20 && y > c.top + 8 && y < c.bottom - 20 ? [b.left, y] : null;
    }, pos);
    if (!r) continue;
    seen++;
    await p.mouse.click(...r);
    await h.wait(20);
    const boxed = await p.evaluate(() => {
      const d = document.querySelector('dialog[open]');
      d?.close();
      return !!d;
    });
    if (boxed !== /^(authors|bibitem|bio_name|bio_text \(empty)/.test(name))
      bad.push(`${name}: ${boxed ? 'a box opened' : 'no box'}`);
    await h.wait(boxed ? 20 : 0);
    const g = await p.evaluate(() => {
      const v = __app.view,
        s = v.state.selection,
        c = v.coordsAtPos(s.head);
      return [s.from, s.toJSON().type, c.left, (c.top + c.bottom) / 2, s.$from.parent.textContent.slice(0, 14)];
    });
    if (g[1] === 'cell' || (Math.abs(g[0] - pos) > 1 && (Math.abs(g[2] - r[0]) > 4 || Math.abs(g[3] - r[1]) > 25)))
      bad.push(`${name} at ${r.map(Math.round)}: ${g[1]} "${g[4]}"`);
  }
  return seen > spots.length / 2
    ? !bad.length || bad.slice(0, 8)
    : `only ${seen} of ${spots.length} places could be seen`;
};
const lists = async (h) => {
  await h.page.evaluate(() => {
    const S = __app.schema,
      N = S.nodes,
      v = __app.view,
      t = S.text(
        'A list item that is long enough to go over more than one line, so that the end of a column can cut it in two.',
      ),
      at = [];
    v.state.doc.forEach((n, o) => {
      if (n.type.name === 'paragraph' && n.content.size > 40) at.push(o + n.nodeSize);
    });
    let tr = v.state.tr;
    for (const q of at.reverse())
      tr = tr.insert(
        q,
        N.bullet_list.create(
          null,
          Array.from({ length: 9 }, () => N.list_item.create(null, [N.paragraph.create(null, t)])),
        ),
      );
    v.dispatch(tr);
  });
  await h.wait(1500);
};
const book = async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), BOOK);
    await h.wait(1500);
    await h.page.click('.tab:text-is("Book")');
    await h.page.click('.pane:not([hidden]) button[aria-label="Whole book"]');
    await h.wait(500);
  },
  zoom = async (h, way, n) => {
    for (let i = 0; i < n; i++) await h.page.locator(`button[aria-label^="Zoom ${way}"]`).last().click();
    await h.wait(500);
  };
await run({
  '[w12] the sample paper': (h) => wrong(h),
  '[w12] a paper with lists that go on in the next column': async (h) => {
    await lists(h);
    return wrong(h, 2);
  },
  'a book with lists': async (h) => {
    await book(h);
    await lists(h);
    return wrong(h, 2);
  },
  enlarged: async (h) => {
    await zoom(h, 'in', 3);
    return wrong(h);
  },
  'one column': async (h) => {
    await h.page.click('.tab:text-is("View")');
    await h.page.click('.pane:not([hidden]) button[aria-label="One column"]');
    await h.wait(600);
    return wrong(h);
  },
  '[NN1] at 70 %': async (h) => {
    await zoom(h, 'out', 3);
    return wrong(h);
  },
  '[WZ1] Ctrl and the wheel zoom the text around the mouse, the wheel alone scrolls': async (h) => {
    const p = h.page,
      bad = [],
      state = () =>
        p.evaluate(() => ({
          zoom: document.querySelector('.page').style.zoom,
          kept: localStorage.getItem('zoom'),
          label: document.querySelector('.status .zl').textContent,
          top: document.querySelector('.canvas').scrollTop,
        })),
      turn = async (d, n = 1) => {
        for (let i = 0; i < n; i++) await p.mouse.wheel(0, d);
        await h.wait(200);
      },
      want = (what, v, x) => {
        if (!v) bad.push([what, x]);
      };
    const c = await p.locator('.canvas').boundingBox();
    await p.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.6);
    await turn(700);
    const a = await state();
    want('the wheel alone scrolls', a.zoom === '1' && a.top > 300, a);
    // A word near the middle of the window, with the mouse on it.
    const pos = await p.evaluate(
        ([x, y]) => __app.view.posAtCoords({ left: x, top: y }).pos,
        [c.x + c.width * 0.3, c.y + c.height * 0.6],
      ),
      at = () =>
        p.evaluate((q) => {
          const r = __app.view.coordsAtPos(q);
          return [r.left, (r.top + r.bottom) / 2];
        }, pos),
      w0 = await at();
    await p.mouse.move(...w0);
    await p.evaluate(() => {
      window.stopped = [];
      addEventListener('wheel', (e) => window.stopped.push(e.defaultPrevented));
    });
    await p.keyboard.down('Control');
    await turn(-100, 5);
    const b = await state(),
      w1 = await at();
    want('larger', b.zoom === '1.5' && b.kept === '1.5' && b.label === '150%', b);
    const stopped = await p.evaluate(() => window.stopped);
    want('the browser does not zoom the window', stopped.length === 5 && stopped.every(Boolean), stopped);
    want('the word stays under the mouse', Math.hypot(w1[0] - w0[0], w1[1] - w0[1]) < 12, [w0, w1]);
    await turn(-3, 3);
    want('a small turn waits', (await state()).zoom === '1.5', await state());
    await turn(-3);
    want('small turns add up', (await state()).zoom === '1.6', await state());
    await turn(100, 20);
    want('not below 50 %', (await state()).zoom === '0.5', await state());
    await turn(-100, 20);
    want('not above 200 %', (await state()).zoom === '2', await state());
    await p.keyboard.up('Control');
    return !bad.length || bad;
  },
  '[w12] back into the footnote after typing elsewhere': async (h) => {
    const at = (t) =>
      h.page.evaluate((t) => {
        const v = __app.view;
        let r;
        v.state.doc.descendants((n, o) => {
          if (!r && n.isText && n.text.includes(t)) r = o + n.text.indexOf(t);
        });
        const n = v.domAtPos(r).node;
        (n.nodeType === 1 ? n : n.parentElement).scrollIntoView({ block: 'center' });
        const c = v.coordsAtPos(r);
        return [c.left, (c.top + c.bottom) / 2];
      }, t);
    await lists(h);
    for (const [t, w] of [
      ['received', 'one '],
      ['shows equations', 'two '],
      ['Month', 'three '],
      ['Document prep', ''],
      ['sample text', 'four '],
    ]) {
      const xy = await at(t).catch(() => null);
      if (!xy) continue;
      await h.wait(200);
      await h.page.mouse.click(...(await at(t)));
      await h.type(w);
      await h.wait(700);
    }
    const n = await h.page.evaluate(() => {
      let t = '';
      __app.view.state.doc.forEach((n) => {
        if (n.type.name === 'thanks') t = n.textContent;
      });
      return t;
    });
    return (/one/.test(n) && /three/.test(n) && /four/.test(n) && !/two/.test(n)) || n.slice(0, 80);
  },
});
