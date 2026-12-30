// Every change in the boxes for references and authors, with Track Changes: Accept all gives what the change gives without tracking, Reject all and Ctrl+Z give the old paper. node tests/regress-boxes-track.mjs [part of a name]
import { run } from './cases/run.mjs';
const R = [
  ['a', 'A. Bee and C. Dee, “First thing,” J. Tests, vol. 1, no. 2, pp. 3–4, 2001.'],
  ['b', 'E. Eff, “Second thing,” J. Tests, vol. 5, 2002.'],
  ['c', 'Something without a form'],
];
const box = (h) => h.page.locator('dialog[open]').last();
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
  );
const click = async (h, t) => {
  await h.page.mouse.click(...(await at(h, t)));
  await h.wait(150);
};
const field = (h, l) => box(h).locator(`[role=textbox][aria-label="${l}"]`),
  fill = async (h, l, t) => {
    await field(h, l).click();
    await h.key('Control+a');
    if (t) await h.type(t);
    else await h.key('Delete');
    await h.wait(30);
  },
  press = async (h, l) => {
    await box(h).locator(`button:text-is("${l}")`).first().click();
    await h.wait(150);
  };
const AU = async (h, s) =>
  h.page.evaluate((s) => {
    const v = __app.view,
      S = __app.schema;
    let at = -1,
      sz = 0,
      i = 0;
    v.state.doc.forEach((n, o) => {
      if (i++ === 1) {
        at = o + 1;
        sz = n.content.size;
      }
    });
    const parts = s
      .split('_')
      .map((x, i) => x && S.text(x, i % 2 ? [S.marks.em.create()] : []))
      .filter(Boolean);
    v.dispatch(v.state.tr.replaceWith(at, at + sz, parts));
  }, s);
const three = 'A. Bee, _Member, IEEE_, C. Dee, and E. Eff, _Fellow, IEEE_';
const OPS = {
  volume: async (h) => {
    await click(h, 'Second thing');
    await fill(h, 'Volume', '77');
    await press(h, 'Save');
  },
  'volume emptied': async (h) => {
    await click(h, 'First thing');
    await fill(h, 'Volume', '');
    await press(h, 'Save');
  },
  'every field': async (h) => {
    await click(h, 'First thing');
    await fill(h, 'Title', 'New one');
    await fill(h, 'Journal', 'Proc. X');
    await fill(h, 'Volume', '9');
    await fill(h, 'Pages', '10-12');
    await fill(h, 'Year', '1999').catch(() => {});
    await press(h, 'Save');
  },
  'type to book': async (h) => {
    await click(h, 'First thing');
    await box(h).locator('select').selectOption('book');
    await press(h, 'Save');
  },
  'delete a reference': async (h) => {
    await click(h, 'Second thing');
    await press(h, 'Delete');
  },
  'two edits in a row': async (h) => {
    await click(h, 'Second thing');
    await fill(h, 'Volume', '77');
    await press(h, 'Save');
    await click(h, 'Second thing');
    await fill(h, 'Volume', '78');
    await fill(h, 'Title', 'Third thing');
    await press(h, 'Save');
  },
  'back to the old value': async (h) => {
    await click(h, 'Second thing');
    await fill(h, 'Volume', '77');
    await press(h, 'Save');
    await click(h, 'Second thing');
    await fill(h, 'Volume', '5');
    await press(h, 'Save');
  },
  'author renamed': async (h) => {
    await click(h, 'C. Dee, and');
    await field(h, 'Name').nth(1).click();
    await h.key('Control+a');
    await h.type('Carla Dee');
    await press(h, 'Close');
  },
  'author up': async (h) => {
    await click(h, 'C. Dee, and');
    await box(h).locator('.people button[aria-label="Move up"]').nth(1).click();
    await press(h, 'Close');
  },
  'author removed': async (h) => {
    await click(h, 'C. Dee, and');
    await box(h).locator('.people button[aria-label="Remove"]').nth(2).click();
    await press(h, 'Close');
  },
  'first author removed, one added': async (h) => {
    await click(h, 'C. Dee, and');
    await box(h).locator('.people button[aria-label="Remove"]').nth(0).click();
    await box(h).locator('.fresh [role=textbox]').click();
    await h.type('D. New');
    await press(h, 'Close');
  },
};
Object.assign(OPS, {
  'citation other picks': async (h) => {
    await h.page.locator('.doc p .cite').first().click();
    await h.wait(200);
    await box(h).locator('.picklist input').nth(0).uncheck();
    await box(h).locator('.picklist input').nth(2).check();
    await box(h).locator('.primary').click();
    await h.wait(150);
  },
  'typed by hand, then the box': async (h) => {
    await click(h, 'Second thing');
    await press(h, 'Edit as text on the page');
    await h.type('Q');
    await h.key('End');
    await h.type(' More.');
    await click(h, 'More words');
    await click(h, '2002.');
    await fill(h, 'Volume', '6');
    await press(h, 'Save');
  },
  'deleted by hand, then the box': async (h) => {
    await h.select('thing,” J. Tests, vol. 5');
    await h.key('Delete');
    await click(h, 'More words');
    await click(h, '2002.');
    const f = field(h, 'Title');
    if (await f.count()) await fill(h, 'Title', 'New');
    else await fill(h, 'Reference', 'All new.');
    await press(h, 'Save');
  },
  'author by hand, then the box': async (h) => {
    await click(h, 'C. Dee, and');
    await press(h, 'Close');
    await h.select('C. Dee');
    await h.type('Zed Zorn');
    await click(h, 'More words');
    await click(h, 'Zorn');
    await field(h, 'Name').nth(0).click();
    await h.key('End');
    await h.type(' Jr');
    await press(h, 'Close');
  },
  grade: async (h) => {
    await click(h, 'C. Dee, and');
    const g = box(h).locator('.people input');
    await g.nth(1).fill('Member, IEEE');
    await g.nth(0).fill('');
    await press(h, 'Close');
  },
});
const BIB = '@article{new1, author={Zed, Amy}, title={Fresh Result}, journal={J. Tests}, year=2024, volume=1}';
/** A citation from the box at the end of the last paragraph: references to pick, and a new one as BibTeX. */
const insertCite = async (h, picks, bib) => {
  await h.endOf('More words.');
  await h.key('Control+Shift+C');
  await h.key('n');
  await h.wait(200);
  for (const i of picks) await box(h).locator('.picklist input').nth(i).check();
  if (bib) await box(h).locator('textarea').fill(bib);
  await box(h).locator('.primary').click();
  await h.wait(200);
};
Object.assign(OPS, {
  'citation of a reference in the list': (h) => insertCite(h, [1]),
  'citation of a new reference': (h) => insertCite(h, [], BIB),
  'citation of an old and a new reference': (h) => insertCite(h, [0], BIB),
  'citation of a new reference, then its volume': async (h) => {
    await insertCite(h, [], BIB);
    await click(h, 'Fresh Result');
    await fill(h, 'Volume', '8');
    await press(h, 'Save');
  },
  'citation of a new reference, and the same once more': async (h) => {
    await insertCite(h, [], BIB);
    await insertCite(h, [], BIB);
  },
});
const clean = (h) =>
  h.page.evaluate(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.isTextblock) {
        let s = n.type.name + ':';
        n.forEach((c) => {
          s += c.isText
            ? c.marks.some((m) => m.type.name === 'em')
              ? `_${c.text}_`
              : c.text
            : `<${c.type.name}${c.attrs.ids ?? ''}>`;
        });
        o.push(s.replace(/__/g, '').replace(/<citation>/, '<citation>'));
      }
    });
    return o;
  });
const cite = async (h) => {
  await h.page.evaluate(() => {
    const v = __app.view;
    let r = -1;
    v.state.doc.descendants((n, o) => {
      if (r < 0 && n.isText && n.text.includes('Words')) r = o + 5;
    });
    v.dispatch(v.state.tr.insert(r, __app.schema.nodes.citation.create({ ids: ['a', 'b'] })));
  });
};
const steps = {};
for (const [n, op] of Object.entries(OPS))
  steps[`[SS5] ${n}`] = async (h) => {
    const start = async () => {
      await h.paper(['h One', 'p Words in the text.', 'p More words.'], R);
      await AU(h, three);
      await cite(h);
      await h.wait(100);
    };
    const out = [];
    await start();
    const zero = await clean(h);
    await op(h);
    const plain = await clean(h);
    if (JSON.stringify(plain) === JSON.stringify(zero) && n !== 'back to the old value') out.push('nothing changed');
    let un;
    for (let i = 0; i < 4; i++) {
      un = await clean(h);
      if (JSON.stringify(un) === JSON.stringify(zero)) break;
      await h.key('Control+z');
      un = await clean(h);
    }
    if (JSON.stringify(un) !== JSON.stringify(zero)) out.push('UNDO ' + diff(un, zero));
    for (const w of ['Accept', 'Reject']) {
      await start();
      await h.track();
      await op(h);
      await h.all(w);
      const g = await clean(h),
        e = w === 'Accept' ? plain : zero;
      if (JSON.stringify(g) !== JSON.stringify(e)) out.push(w + ' ' + diff(g, e));
    }
    return out.length ? out.join('\n      ') : true;
  };
function diff(a, b) {
  return `GOT ${JSON.stringify(a.filter((x) => !b.includes(x)))} WANT ${JSON.stringify(b.filter((x) => !a.includes(x)))}`;
}
await run(steps);
