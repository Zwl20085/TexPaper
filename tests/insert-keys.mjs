// The two menus at the cursor: Ctrl+Shift+C refers to something, Ctrl+/ puts in something new. node tests/insert-keys.mjs [part of a name]
import { run } from './cases/run.mjs';
const R = [
  ['a', 'A. Bee, “First thing,” J. Tests, 2001.'],
  ['b', 'E. Müller, “Soft-switching thing,” J. Tests, 2002.'],
  ['c', 'G. Gee, “Third thing,” J. Tests, 2003.'],
];
const paper = async (h, more = []) => {
  await h.paper(['h One', 'p Words in the text.', 't a|b/c|d', 'e a+b', 't e|f/g|h', 'h Two', 'p Last.', ...more], R);
  await h.endOf('Words in the text');
  await h.key('ArrowLeft');
};
const marks = (h) =>
  h.page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'citation') o.push(n.attrs.ids.join('+'));
      if (n.type.name === 'crossref') o.push(n.attrs.target);
    });
    return o.join();
  });
const same = (a, b) => (JSON.stringify(a) === JSON.stringify(b) ? true : a),
  shown = (h) => h.page.locator('.pmbox').count(),
  rows = (h) => h.page.locator('.pmlist [role=option] b').allTextContents(),
  focused = (h) => h.page.evaluate(() => __app.view.hasFocus());
/** Clicks the mark before the cursor, as the mouse or an arrow key does it. */
const pick = (h) =>
  h.page.evaluate(() => {
    const v = __app.view,
      p = v.state.selection.head - 1;
    const N =
      Object.getPrototypeOf(v.state.selection.constructor).jsonID &&
      Object.getPrototypeOf(v.state.selection.constructor);
    v.dispatch(v.state.tr.setSelection(N.fromJSON(v.state.doc, { type: 'node', anchor: p })));
  });
const labels = (h) =>
  h.page.evaluate(() =>
    [...document.querySelectorAll('.doc .xref')].map((x) => getComputedStyle(x, '::before').content.replace(/"/g, '')),
  );
const REF = 'Control+Shift+C',
  NEW = 'Control+/';
await run({
  '[IK1] literature: letter, filter, Enter, and typing goes on behind it': async (h) => {
    await paper(h);
    await h.key(REF, 'c');
    await h.type('muller soft switching');
    await h.wait(50);
    if ((await rows(h)).length !== 2) return rows(h);
    await h.key('Enter');
    if ((await shown(h)) || !(await focused(h))) return 'menu stays or focus lost';
    await h.type('XY');
    if ((await marks(h)) !== 'b') return marks(h);
    return /textXY\./.test(await h.text()) || h.text();
  },
  '[IK1] several references at once, and Ctrl+Z takes them out': async (h) => {
    await paper(h);
    const was = await h.json();
    await h.key(REF, REF, 'Shift+Enter', 'ArrowDown', 'ArrowDown', 'Shift+Enter', 'Enter');
    if ((await marks(h)) !== 'a+c') return marks(h);
    await h.key('Control+z');
    return (await h.json()) === was || 'not undone';
  },
  '[IK1] a number finds exactly that one first': async (h) => {
    await paper(h);
    await h.key(REF, 'c');
    await h.type('3');
    await h.key('Enter', REF, 't');
    await h.type('ii');
    await h.key('Enter', REF, 's', 'ArrowDown', 'Enter', REF, 'e', 'Enter');
    const l = (await marks(h)).split(',');
    const t = await labels(h);
    return same([l[0], ...t], ['c', 'Table II', 'Section II', '(1)']);
  },
  '[IK1] kinds that the paper lacks are off, and Escape goes back one level at a time': async (h) => {
    await paper(h);
    const was = await h.json();
    await h.key(REF);
    if (!(await h.page.locator('.pm button:has-text("Figure")').isDisabled())) return 'figure on';
    await h.key('f');
    if (await h.page.locator('.pmsub').count()) return 'opened';
    await h.key('t', 'Escape');
    if ((await h.page.locator('.pmsub').count()) || !(await shown(h))) return 'both gone';
    await h.key('ArrowDown', 'ArrowRight');
    if (!(await h.page.locator('.pmsub').count())) return 'arrow';
    await h.key('ArrowLeft', 'Escape');
    return (!(await shown(h)) && (await focused(h)) && (await h.json()) === was) || 'changed';
  },
  '[IK1] the last line opens the box for a new reference, and stands in the list': async (h) => {
    await paper(h);
    await h.key(REF, 'c');
    const a = await h.page.locator('.pmsub').boundingBox(),
      b = await h.page.locator('.pmmore').boundingBox();
    if (b.y + b.height > a.y + a.height || b.x > a.x + 20) return [a, b];
    await h.key('ArrowUp', 'Enter');
    return same(await h.page.locator('dialog h2').textContent(), 'Citation');
  },
  '[IK1] on a citation the key opens its box': async (h) => {
    await paper(h);
    await h.key(REF, 'c', 'Enter');
    await pick(h);
    await h.key(REF);
    return same([await shown(h), await h.page.locator('dialog h2').textContent()], [0, 'Citation']);
  },
  '[IK1] behind a selected formula, not in its place': async (h) => {
    await paper(h);
    await h.page.evaluate(() => {
      const v = __app.view;
      v.dispatch(v.state.tr.replaceSelectionWith(__app.schema.nodes.inline_math.create({ latex: 'x' })));
    });
    await pick(h);
    await h.key(REF, 'c', 'Enter');
    return /"x".*"citation"/.test(await h.json()) || 'formula gone';
  },
  '[IK2] a table by letter and arrows, with the cursor in its caption': async (h) => {
    await paper(h);
    await h.key(NEW, 't', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter');
    await h.type('Ratings');
    return same(
      await h.page.evaluate(() => {
        let r;
        __app.view.state.doc.forEach((n) => {
          if (n.type.name === 'table_block' && n.firstChild.textContent === 'Ratings')
            r = [n.child(1).childCount, n.child(1).firstChild.childCount];
        });
        return r;
      }),
      [4, 5],
    );
  },
  '[IK2] heading, footnote, equation box, figure window, shortcuts': async (h) => {
    await paper(h);
    await h.endOf('Last');
    await h.key('Enter', NEW, 'h');
    await h.type('2');
    await h.key('Enter');
    await h.type('Sub');
    if (!(await h.blocks()).includes('heading:Sub')) return h.blocks();
    await h.endOf('Words in the text');
    await h.key(NEW, 'n');
    await h.wait(100);
    await h.type('A note');
    await h.page.click('dialog .primary');
    await h.wait(80);
    if (!/"text":"A note"/.test(await h.json())) return 'no footnote';
    const [f] = await Promise.all([h.page.waitForEvent('filechooser'), h.key(NEW, 'f')]);
    if (!f) return 'no file window';
    await f.setFiles([]).catch(() => 0);
    await h.key(NEW, 'k');
    await h.wait(100);
    if ((await h.page.locator('dialog h2').textContent()) !== 'Keyboard shortcuts') return 'no list';
    await h.key('Escape', NEW, 'e');
    await h.page.waitForSelector('dialog math-field');
    return true;
  },
  '[IK2] with the mouse: hover opens the second level, a click inserts, a click outside closes': async (h) => {
    await paper(h);
    await h.key(REF);
    await h.page.hover('.pm button:has-text("Table")');
    await h.wait(350);
    await h.page.click('.pmlist [role=option]:has-text("Table II")');
    if ((await labels(h)).length !== 1) return labels(h);
    await h.key(NEW);
    await h.page.mouse.click(5, 940);
    return same(await shown(h), 0);
  },
  '[IK2] a Chinese input method: the letter still counts, and what is being composed stays': async (h) => {
    await paper(h);
    await h.key(REF);
    await h.page.evaluate(() =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Process', code: 'KeyC', keyCode: 229, bubbles: true, cancelable: true }),
      ),
    );
    await h.wait(60);
    if (!(await h.page.locator('.pmlist').count())) return 'not opened';
    await h.page.evaluate(() =>
      document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 229,
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    return same([await shown(h), await marks(h)], [1, '']);
  },
  '[IK2] Track Changes records what came from the menus': async (h) => {
    await paper(h);
    await h.track();
    await h.endOf('Words in the text');
    await h.key(REF, 'c', 'Enter');
    return h.page.evaluate(() => {
      let r = 'not marked';
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'citation' && n.marks.some((m) => m.type.name === 'ins')) r = true;
      });
      return r;
    });
  },
  '[IK2] without the cursor in the text the keys work too, and in a box they do nothing': async (h) => {
    await paper(h);
    await h.page.evaluate(() => document.activeElement.blur());
    await h.key(NEW);
    if (!(await shown(h))) return 'nothing';
    await h.key(NEW);
    if (await shown(h)) return 'does not close';
    await h.key(NEW, 'n');
    await h.wait(100);
    await h.key(REF, NEW);
    return same(await shown(h), 0);
  },
  '[IK3] on the finished page the menu stands at the cursor there': async (h) => {
    await paper(h);
    await h.built();
    await h.page.click('.ph button:has-text("Edit on this page")');
    await h.wait(1500);
    await h.endOf('Words in the text');
    await h.wait(300);
    const c = await h.page.locator('.pgcaret').boundingBox();
    await h.key(REF);
    const m = await h.page.locator('.pm').boundingBox();
    if (Math.abs(m.x - c.x) > 3 || Math.abs(m.y - c.y - c.height) > 12) return [c, m];
    await h.page.screenshot({ path: 'test-output/ik-page.png' });
    await h.key('c', 'Enter');
    await h.type('Z');
    if ((await marks(h)) !== 'a') return marks(h);
    await h.key(NEW, 't', 'Enter');
    await h.type('Cap');
    return (await h.blocks()).some((b) => b === 'table_block:Cap') || h.blocks();
  },
});
