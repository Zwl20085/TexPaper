// References, Track Changes, finding, undo and the ribbon: what once went wrong while writing. node tests/regress-writing.mjs [part of a name]
import { run } from './cases/run.mjs';
const REFS = [
    ['k1', 'A. First, the first source of all.'],
    ['k2', 'B. Second, the second source.'],
    ['k3', 'C. Third, the third source.'],
  ],
  same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cited = async (h) => {
  await h.paper(['p Text.'], REFS);
  await h.page.evaluate(() => {
    const v = __app.view;
    let at = -1;
    v.state.doc.descendants((n, o) => {
      if (n.textContent === 'Text.') at = o + n.nodeSize - 1;
    });
    const c = (id) => __app.schema.nodes.citation.create({ ids: [id] });
    v.dispatch(v.state.tr.insert(at, [c('k1'), c('k2')]));
  });
  await h.wait(200);
};
const rejected =
  (does, paper = ['h Heading', 'p First paragraph here.', '- item one/item two', 'p Second paragraph here.']) =>
  async (h) => {
    await h.paper(paper, REFS);
    const all = async () => [await h.blocks(), await h.refs()],
      a = await all();
    await h.track();
    const j = await h.json();
    await does(h);
    if ((await h.json()) === j) return 'nothing changed';
    await h.all('Reject');
    const b = await all();
    return same(a, b) || { a, b };
  };
const reopened = async (h) => {
  await h.page.evaluate(async () => {
    const z = await __app.toZip(__app.view.state.doc, __app.assets);
    await __app.open(new File([z], 'x.zip'));
  });
  await h.wait(1200);
  await h.page.click('.tab:has-text("Review")');
};
await run({
  '[X4] Enter in a reference and Backspace give it back': async (h) => {
    await cited(h);
    await h.select('first source');
    await h.key('Enter', 'Backspace');
    const r = await h.refs();
    return (
      same(
        r.filter((x) => x[1]),
        REFS,
      ) || r
    );
  },
  '[X4] Enter in the last reference and Backspace': async (h) => {
    await cited(h);
    await h.select('third source');
    await h.key('Enter', 'Backspace');
    const r = await h.refs();
    return (
      same(
        r.filter((x) => x[1]),
        REFS,
      ) || r
    );
  },
  '[V2] Enter before a reference leaves its key with its text': async (h) => {
    await cited(h);
    await h.select('A. First');
    await h.key('Enter');
    const r = await h.refs();
    return r.some(([k, t]) => k === 'k1' && t === REFS[0][1]) || r;
  },
  '[X5] Enter in a reference is taken back by Reject all': rejected(async (h) => {
    await h.select('second source');
    await h.key('Enter');
  }),
  '[X5] Enter at the end of a reference': rejected(async (h) => {
    await h.endOf('third source.');
    await h.key('Enter');
  }),
  '[H1] Enter in a list with Track Changes on makes an item': async (h) => {
    await h.paper(['- item one/item two'], []);
    await h.track();
    await h.endOf('item one');
    await h.key('Enter');
    await h.type('new');
    const l = (await h.page.locator('.doc li').allTextContents()).map((x) => x.replace('¶', ''));
    return same(l, ['item one', 'new', 'item two']) || l;
  },
  '[H2] pasted text with a list is recorded': rejected(async (h) => {
    await h.select('paragraph here');
    await h.pasteHtml('<p>one</p><ul><li>two</li><li>three</li></ul><p>four</p>');
  }),
  '[H4] Delete at the end of a heading before a list': rejected(
    async (h) => {
      await h.endOf('Heading');
      await h.key('Delete');
    },
    ['h Heading', '- item one/item two', 'p End.'],
  ),
  '[H4] Backspace at the start of a list item': rejected(async (h) => {
    await h.select('item two');
    await h.key('Backspace');
  }),
  '[U2] a figure moved with Track Changes on keeps its references': async (h) => {
    await h.track();
    const m = async (t) => {
      const b = await h.page.locator(t).first().boundingBox();
      return b;
    };
    await h.page.evaluate(() => [...document.querySelectorAll('.doc h2')].at(-1).scrollIntoView({ block: 'center' }));
    await h.wait(200);
    const f = await m('.doc figure img, .doc figure canvas'),
      t = await h.page.locator('.doc p', { hasText: 'Use File' }).boundingBox();
    await h.page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
    await h.page.mouse.down();
    await h.page.mouse.move(f.x + f.width / 2 + 10, f.y + f.height / 2 + 5, { steps: 3 });
    await h.page.mouse.move(t.x + 60, t.y + 8, { steps: 10 });
    await h.page.mouse.up();
    await h.wait(400);
    const moved = (await h.blocks()).filter((x) => x.startsWith('figure')).length === 2;
    await h.all('Accept');
    const n = await h.lost();
    return (moved && n === 0) || { moved, lost: n };
  },
  '[V3] a section moved with Track Changes on keeps its references': async (h) => {
    await h.track();
    await h.select('Figures and Tables', 'is drawn from');
    await h.cut();
    await h.endOf('Use File');
    await h.key('Enter');
    await h.paste();
    await h.all('Accept');
    const n = await h.lost();
    return n === 0 || n;
  },
  '[W1] a line break as the only tracked change can be set by LaTeX': async (h) => {
    await h.paper(['p First paragraph here.']);
    await h.track();
    await h.select('paragraph here');
    await h.key('Shift+Enter');
    const t = await h.tex();
    return !t.includes('\\tcbr') || /command\{?\\tcbr/.test(t) || 'the command is not defined';
  },
  '[W2] the style it already has is no step to undo': async (h) => {
    await h.paper(['h Heading', 'p First paragraph here.']);
    const a = await h.json();
    await h.endOf('here.');
    await h.type('X');
    await h.wait(700);
    await h.select('Heading');
    await h.key('Control+Alt+1');
    await h.wait(700);
    await h.key('Control+z');
    return (await h.json()) === a || 'the first Ctrl+Z does nothing';
  },
  '[Y1] Replace passes over deleted text': async (h) => {
    await h.paper(['p gone wolt stays', 'p another wolt']);
    await h.track();
    await h.select('wolt', 'wolt');
    await h.key('Delete');
    await h.track().catch(() => {});
    await replace(h, 'wolt', 'volt');
    const t = await h.text();
    await h.all('Accept');
    const u = await h.text();
    return (!/gone volt/.test(t) && /gone +stays/.test(u)) || { t, u };
  },
  '[Y2] Find looks in footnotes, or says that it does not': async (h) => {
    await h.paper(['p Text wolt.']);
    await h.page.evaluate(() => {
      const v = __app.view;
      let at = 0;
      v.state.doc.descendants((n, o) => {
        if (n.textContent === 'Text wolt.') at = o + n.nodeSize - 1;
      });
      v.dispatch(v.state.tr.insert(at, __app.schema.nodes.footnote.create({ text: 'A wolt in a note.' })));
    });
    await replace(h, 'wolt', 'volt');
    const n = await h.page.evaluate(() => {
      let r = '';
      __app.view.state.doc.descendants((x) => {
        if (x.type.name === 'footnote') r = x.attrs.text;
      });
      return r;
    });
    return /volt/.test(n) || /footnote/i.test((await h.page.locator('.toast, .find').allTextContents()).join()) || n;
  },
  '[Y3] Replace keeps a capital letter': async (h) => {
    await h.paper(['h Wolt meter', 'p A wolt.']);
    await replace(h, 'wolt', 'volt');
    const t = await h.text();
    return /Volt meter A volt\./.test(t) || t;
  },
  '[R2] paragraphs pasted into the title keep a space between them': async (h) => {
    await h.paper(['p Text.']);
    await h.endOf('The title');
    await h.pasteHtml('<p>first para</p><p>second para</p>');
    return /first para second para/.test(await h.text()) || (await h.text());
  },
  '[U4] Delete takes the picture that was clicked, not the whole figure': async (h) => {
    await h.page.evaluate(() => {
      const v = __app.view;
      let at = -1,
        im;
      v.state.doc.descendants((n, o) => {
        if (n.type.name === 'figure') {
          at = o;
          im = n.attrs.images;
        }
      });
      v.dispatch(
        v.state.tr.setNodeMarkup(at, null, {
          ...v.state.doc.nodeAt(at).attrs,
          images: [
            { ...im[0], width: 0.48 },
            { ...im[0], width: 0.48 },
          ],
        }),
      );
    });
    await h.wait(300);
    await h.page.locator('.doc figure img, .doc figure canvas').nth(1).click();
    await h.key('Delete');
    const n = await h.page.evaluate(() => {
      let r = 0;
      __app.view.state.doc.descendants((x) => {
        if (x.type.name === 'figure') r += x.attrs.images.length;
      });
      return r;
    });
    return n === 1 || `${n} pictures left`;
  },
  '[U5] a table is dragged by the square at its corner': async (h) => {
    await h.paper(['p First.', 't one|two/three|four', 'p Second.', 'p Third.']);
    const m = h.page.mouse,
      c = await h.page.locator('.doc .tb table').boundingBox();
    await m.move(c.x + 20, c.y + 10);
    await h.wait(200);
    const g = await h.page.locator('.tmove').boundingBox(),
      t = await h.page.locator('.doc p', { hasText: 'Third.' }).boundingBox();
    await m.move(g.x + g.width / 2, g.y + g.height / 2);
    await m.down();
    await m.move(g.x + 20, g.y + 20, { steps: 3 });
    await m.move(t.x + 40, t.y + t.height - 2, { steps: 10 });
    await m.up();
    await h.wait(250);
    const b = await h.blocks();
    return b.findIndex((x) => x.startsWith('table')) > b.indexOf('paragraph:Second.') || b;
  },
  '[K1] a very long header is named or made to fit': async (h) => {
    await h.page.evaluate(async () => {
      const d = __app.view.state.doc;
      await __app.setDoc(
        d.type.create(
          { ...d.attrs, running: 'AUTHOR et al.: ' + 'A VERY LONG RUNNING TITLE THAT GOES ON '.repeat(6) },
          d.content,
        ),
      );
    });
    const b = await h.built();
    const over = await h.page.evaluate(() => /Overfull \\hbox \((\d{2,})/.test(__app.build.log ?? ''));
    return !over || /header/i.test(b) || b;
  },
  '[N5] buttons of a folded group stay in their place at 1100 px': async (h) => {
    await h.page.setViewportSize({ width: 1100, height: 900 });
    await h.page.click('.tab:has-text("Layout")');
    await h.wait(300);
    const bad = await h.page.evaluate(() =>
      [...document.querySelectorAll('.pane:not([hidden]) button')]
        .filter((b) => b.offsetParent && b.textContent.trim() && b.scrollWidth > b.clientWidth + 2)
        .map((b) => b.textContent),
    );
    return bad.length === 0 || bad;
  },
  '[N3] an empty line at the very end survives saving': async (h) => {
    await h.paper(['p Text.', 'p ', 'p ']);
    const a = (await h.blocks()).length;
    await h.page.evaluate(async () => {
      const z = await __app.toZip(__app.view.state.doc, __app.assets);
      await __app.open(new File([z], 'x.texpaper'));
    });
    await h.wait(500);
    const b = (await h.blocks()).length;
    return a === b || { a, b };
  },
  ...Object.fromEntries(
    [
      [
        '[KK1] bold',
        async (h) => {
          await h.select('First', 'words');
          await h.key('Control+b');
        },
      ],
      [
        '[KK1] a paragraph made a heading',
        async (h) => {
          await h.select('Second');
          await h.key('Control+Alt+2');
        },
      ],
      [
        '[KK2] Enter and words at the end of the footnote of the first page, saved and opened',
        async (h) => {
          await h.endOf('First footnote.');
          await h.key('Enter');
          await h.type('More.');
          await reopened(h);
        },
      ],
      [
        '[KK3] Enter in a heading, saved and opened',
        async (h) => {
          await h.select('of Case');
          await h.key('Enter');
          await reopened(h);
        },
      ],
    ].map(([n, does]) => [
      `${n}, with Track Changes on, is taken back by Reject all`,
      async (h) => {
        await h.paper(['h Study of Case', 'p First words here.', 'p Second words.'], REFS);
        const look = () =>
            h.page.evaluate(() => {
              const o = [];
              __app.view.state.doc.descendants((n) => {
                if (n.isTextblock)
                  o.push(
                    `${n.type.name}:${n.children.map((c) => (c.marks.some((m) => m.type.name === 'strong') ? `<b>${c.textContent}</b>` : c.textContent)).join('')}`,
                  );
              });
              return o;
            }),
          a = await look();
        await h.track();
        await does(h);
        if (await h.page.locator('button[aria-label="Reject all"]').isEnabled()) await h.all('Reject');
        const b = await look();
        return same(a, b) || b.filter((x) => !a.includes(x));
      },
    ]),
  ),
  ...Object.fromEntries(
    ['p Last text.', 'h Last title'].flatMap((last) =>
      ['Enter', 'Delete', 'x'].map((key) => [
        `${key} over a selection from ${last.startsWith('h') ? 'a heading' : 'a paragraph'} into the references`,
        async (h) => {
          await h.paper(['p Text.', last], REFS);
          await h.select('Last', 'B. Second');
          h.page.on('pageerror', (e) => {
            h.crash = e.message;
          });
          if (key === 'x') await h.type('x');
          else await h.key(key);
          await h.wait(200);
          const r = await h.refs();
          return (
            (!h.crash && r.some(([, t]) => t.includes('Third')) && !r.some(([, t]) => t.includes('First'))) || {
              crash: h.crash,
              r,
              b: await h.blocks(),
            }
          );
        },
      ]),
    ),
  ),
});
async function replace(h, a, b) {
  await h.key('Control+f');
  await h.page.fill('input[aria-label="Find"]', a);
  await h.wait(100);
  await h.page.fill('input[aria-label="Replace with"]', b);
  await h.page.click('button:text-is("Replace all")');
  await h.wait(200);
}
