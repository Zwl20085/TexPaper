// Cut, copy, paste and drag: nothing may vanish or land in the wrong place. node tests/regress-clipboard.mjs [part of a name]
import { run } from './cases/run.mjs';
import { BOOK } from './book-sample.mjs';
/** A paper with one paragraph or more, and the reference q if it is wanted. */
const CITED = (body, ref) =>
  `\\documentclass[journal]{IEEEtran}\\begin{document}\\title{T}\\author{A}\\maketitle\n${body}\n\n${ref ? '\\begin{thebibliography}{1}\\bibitem{q} Q. Author, Work Q, 2020.\\end{thebibliography}' : ''}\\end{document}`;
const MIX = [
    'h Intro',
    'p First paragraph here.',
    'f The figure caption',
    'e a=b+c',
    'p Second paragraph here.',
    't one|two/three|four',
    'h Second heading',
    'p Third paragraph here.',
    '- item one/item two',
    'p Fourth paragraph here.',
  ],
  REFS = [
    ['k1', 'A. First, first source.'],
    ['k2', 'B. Second, second source.'],
  ];
/** Cut and pasted at once: the paper has to be as it was. */
const there = async (h, does) => {
  const a = await h.sum(),
    b = await h.text();
  await does();
  await h.cut();
  if ((await h.sum()) === a) return 'nothing was cut';
  await h.paste();
  const c = await h.text();
  return ((await h.sum()) === a && c === b) || { before: b, after: c };
};
const around = (a, b, more) => async (h) => {
  await h.paper([...(more ?? []), ...MIX], REFS);
  return there(h, () => h.select(a, b));
};
const into = (where) => async (h) => {
  await h.paper(MIX, REFS);
  const a = await h.sum();
  await h.select('Second paragraph', 'Third paragraph');
  await h.cut();
  const cut = await h.sum();
  await h.select(where);
  await h.paste();
  const b = await h.sum();
  if (b === a) return true;
  const said = await h.page.locator('.toast').allTextContents();
  return (b === cut && said.length > 0) || { what: 'something of it is gone', said, blocks: await h.blocks() };
};
const CC = [
  ['k1', 'Alpha source one.'],
  ['k2', 'Beta source two.'],
  ['k3', 'Gamma source three.'],
];
await run({
  '[X0] everything cut and pasted': async (h) => {
    await h.paper(MIX, REFS);
    return there(h, async () => {
      await h.select('First paragraph');
      await h.key('Control+a');
    });
  },
  '[X0] everything copied into a new paper': async (h) => {
    await h.paper(MIX, REFS);
    const a = await h.sum();
    await h.select('First paragraph');
    await h.key('Control+a');
    await h.copy();
    await h.paper(['p ']);
    await h.page.locator('.doc p').last().click();
    await h.paste();
    const b = await h.sum();
    return (
      (['The title', 'A. Author', 'The abstract.', 'Second paragraph', 'second source'].every(
        (x) => b.length >= a.length - 30,
      ) &&
        (await h.text()).includes('Second paragraph here.')) || { after: await h.text() }
    );
  },
  '[X0] from the title into the text': around('title', 'Second paragraph'),
  '[X0] from the abstract into the text': around('abstract', 'Third'),
  '[X0] from a heading into the references': around('Second heading', 'B. Second'),
  '[X0] from a paragraph into the references': around('Third paragraph', 'A. First'),
  '[X1] from a paragraph into a table': around('First', 'three'),
  '[X1] from a table into a paragraph': around('wo', 'Third'),
  '[X1] from a caption into a paragraph': around('figure caption', 'Second paragraph'),
  '[X1] from a list into a paragraph': around('item two', 'Fourth'),
  '[X1] from a table caption into a table': around('caption', 'three', ['p Start']),
  '[X1] from a nomenclature into a paragraph': around('beta', 'First', ['n S1=alpha/S2=beta/S3=gamma']),
  '[X1] with the mouse, from below up into a table': async (h) => {
    await h.paper([
      't one|two/three|four',
      'h Heading',
      'p First paragraph here.',
      'f The figure caption',
      'p Second paragraph here.',
    ]);
    return there(h, () => h.sweep('Second paragraph', 'three'));
  },
  '[X2] table rows cut and pasted at once': async (h) => {
    await h.paper(['t a1|a2/b1|b2/c1|c2', 'p After.']);
    return there(h, () => h.sweep('b1', 'c2'));
  },
  '[X2] only the meanings cut and pasted at once': async (h) => {
    await h.paper(['n S1=alpha/S2=beta/S3=gamma', 'p After.']);
    return there(h, () => h.sweep('beta', 'gamma'));
  },
  '[X2] only one column of a table': async (h) => {
    await h.paper(['t a1|a2/b1|b2/c1|c2', 'p After.']);
    return there(h, () => h.sweep('b2', 'c2'));
  },
  '[X2] rows of a nomenclature cut and pasted at once': async (h) => {
    await h.paper(['n S1=alpha/S2=beta/S3=gamma', 'p After.']);
    return there(h, () => h.sweep('S2', 'gamma'));
  },
  '[X3] the mouse goes from a table out into the text': async (h) => {
    await h.paper(['t one|two/three|four', 'p First paragraph here.', 'p Second paragraph here.']);
    await h.sweep('three', 'Second paragraph', 3);
    await h.key('Delete');
    return !(await h.text()).includes('First paragraph') || 'only cells were selected';
  },
  '[U6] [Z1] a passage with a table and an equation, into a caption': into('figure caption'),
  '[Z1] into a table cell': async (h) => {
    await h.paper([...MIX, 't inner|cell'], REFS);
    const a = await h.sum();
    await h.select('First paragraph', 'Second paragraph');
    await h.cut();
    const cut = await h.sum();
    await h.select('inner');
    await h.paste();
    const b = await h.sum();
    return b === a || (b === cut && (await h.page.locator('.toast').count()) > 0) || { blocks: await h.blocks() };
  },
  '[Z1] into the footnote of the first page': into('First footnote'),
  '[Z1] into a reference': into('B. Second'),
  '[Z2] many paragraphs in the footnote of the first page still build': async (h) => {
    await h.paper([...Array.from({ length: 300 }, (_, i) => `p Line ${i} of a long text.`), 'p End.']);
    await h.select('Line 0 ', 'Line 299 of a long text.');
    await h.copy();
    await h.endOf('First footnote.');
    await h.paste();
    const b = await h.built();
    return !/LaTeX problem|could not/.test(b) || b;
  },
  '[Z3] a table cell from outside that claims 999 rows': async (h) => {
    await h.paper(['p Here.']);
    await h.endOf('Here.');
    await h.key('Enter');
    await h.pasteHtml('<table><tr><td rowspan="999" colspan="999">a</td><td>b</td></tr><tr><td>c</td></tr></table>');
    const t = await h.tex();
    return (t.length < 30000 && !/m\{-/.test(t)) || t.length;
  },
  '[U1] a reference moved to the top stays whole': async (h) => {
    await h.paper(['p Text.'], REFS);
    await h.triple('B. Second');
    await h.cut();
    await h.select('A. First');
    await h.paste();
    const r = await h.refs();
    return (
      (r.filter(([, t]) => t.trim()).length === 2 &&
        r.some(([k, t]) => k === 'k2' && t === REFS[1][1]) &&
        r.some(([k, t]) => k === 'k1' && t === REFS[0][1])) ||
      r
    );
  },
  '[U3] a passage pasted into another paper brings its references; the two cross-references to what was not copied point at nothing':
    async (h) => {
      await h.select('This paragraph starts', 'things move.');
      await h.copy();
      await h.paper(['p Here.']);
      await h.endOf('Here.');
      await h.key('Enter');
      await h.paste();
      return (
        ((await h.lost()) === 2 && (await h.refs()).length === 3) || { lost: await h.lost(), refs: await h.refs() }
      );
    },
  '[U8] a word cut and pasted elsewhere brings and leaves one space': async (h) => {
    await h.paper(['p The quick brown fox runs away.']);
    await h.select('quick', 'quick');
    await h.cut();
    await h.endOf('runs');
    await h.select(' away');
    await h.paste();
    const t = await h.text();
    return t.includes('The brown fox runs quick away.') || t;
  },
  '[V1] a heading moved with three clicks stays a heading': async (h) => {
    await h.paper(['h One', 'p Text one.', 'h Two', 'p Text two.']);
    await h.triple('Two');
    await h.cut();
    await h.select('One');
    await h.paste();
    const b = (await h.blocks()).slice(5, 9);
    return (b.includes('heading:Two') && b.includes('heading:One') && !b.includes('heading:')) || b;
  },
  '[V1] a list item moved with three clicks stays an item': async (h) => {
    await h.paper(['p Start.', '- item one/item two/item three', 'p End.']);
    await h.triple('item three');
    await h.cut();
    await h.select('item one');
    await h.paste();
    const l = await h.page.locator('.doc li').allTextContents();
    return JSON.stringify(l) === '["item three","item one","item two"]' || l;
  },
  'a section cut and pasted keeps every label, once': async (h) => {
    const a = (await h.tex()).match(/\label\{[^}]*\}/g).sort();
    await h.select('Figures and Tables', 'is drawn from');
    await h.cut();
    await h.endOf('Use File');
    await h.key('Enter');
    await h.paste();
    const b = (await h.tex()).match(/\label\{[^}]*\}/g).sort();
    return (JSON.stringify(a) === JSON.stringify(b) && (await h.lost()) === 0) || { a, b };
  },
  '[CC1] all references cut and pasted with Track Changes on, then Reject all': async (h) => {
    await h.paper(['p Text.'], CC);
    const a = await h.refs();
    await h.track();
    await h.select('Alpha source one.', 'Gamma source three.');
    await h.cut();
    await h.paste();
    await h.all('Reject');
    const b = await h.refs();
    return JSON.stringify(a) === JSON.stringify(b) || { b, blocks: await h.blocks() };
  },
  '[CC1] all references cut and pasted with Track Changes on, then Accept all': async (h) => {
    await h.paper(['p Text.'], CC);
    const a = (await h.refs()).map((r) => r[1]);
    await h.track();
    await h.select('Alpha source one.', 'Gamma source three.');
    await h.cut();
    await h.paste();
    await h.all('Accept');
    const b = (await h.refs()).map((r) => r[1]).filter(Boolean);
    return JSON.stringify(a) === JSON.stringify(b) || { b, blocks: await h.blocks() };
  },
  '[CC2] a part over three references cut and pasted with Track Changes on, then Reject all': async (h) => {
    await h.paper(['p Text.'], CC);
    const a = await h.refs();
    await h.track();
    await h.select('source one.', 'Gamma');
    await h.cut();
    await h.paste();
    await h.all('Reject');
    const b = await h.refs();
    return JSON.stringify(a) === JSON.stringify(b) || b;
  },
  '[CC3] from the caption into the table, cut and pasted with Track Changes on, then Accept all: one table': async (
    h,
  ) => {
    await h.paper(['p First.', 't one|two/three|four/five|six', 'p End.']);
    const a = await h.blocks();
    await h.track();
    await h.select('caption', 'three');
    await h.cut();
    await h.paste();
    await h.all('Accept');
    const b = await h.blocks();
    return JSON.stringify(a) === JSON.stringify(b) || b;
  },
  ...Object.fromEntries(
    [
      ['an equation', (N, t) => N.equation.create({ id: 'e9', latex: 'x=y' })],
      [
        'a table',
        (N, t, S) =>
          N.table_block.create({ id: 't9' }, [
            N.caption.create(null, t('Cap')),
            N.table.create(null, [
              N.table_row.create(null, [N.table_cell.create(null, N.paragraph.create(null, t('cell')))]),
            ]),
          ]),
      ],
      ['a figure', (N, t) => N.figure.create({ id: 'f9', images: [] }, N.caption.create(null, t('Cap')))],
    ].flatMap(([name, make]) =>
      ['paste', 'type'].map((then) => [
        `[EE1] all references cut, then ${then === 'type' ? 'a word typed' : 'pasted'}, with ${name} before them`,
        async (h) => {
          await h.paper(['p Text.'], CC);
          await h.page.evaluate((f) => {
            const v = __app.view,
              N = __app.schema.nodes,
              n = eval(f)(N, (x) => __app.schema.text(x));
            let at = -1;
            v.state.doc.forEach((x, o) => {
              if (x.type.name === 'bibliography') at = o;
            });
            v.dispatch(v.state.tr.insert(at, n));
          }, `(${make})`);
          await h.wait(150);
          const a = await h.blocks();
          await h.select('Alpha source one.', 'Gamma source three.');
          await h.cut();
          if (then === 'paste') {
            await h.paste();
            const b = await h.blocks();
            return JSON.stringify(a) === JSON.stringify(b) || b;
          }
          await h.type('word');
          const b = await h.blocks();
          return b.some((x) => x.startsWith(a.at(-2).split(':')[0])) || b;
        },
      ]),
    ),
  ),
  '[HH1] a section pasted at the start of a later heading leaves no empty heading': async (h) => {
    await h.paper(['h One', 'p First text.', 'h Two', 'p Second text.', 'h Three', 'p Third text.']);
    await h.select('One', 'First text.');
    await h.cut();
    await h.select('Three');
    await h.key('Home');
    await h.paste();
    const b = await h.blocks();
    return (
      b.slice(-7, -1).join() ===
        'heading:Two,paragraph:Second text.,heading:One,paragraph:First text.,heading:Three,paragraph:Third text.' || b
    );
  },
  '[HH1] a copied section pasted at the start of a heading': async (h) => {
    await h.paper(['h One', 'p First text.', 'h Two', 'p Second text.']);
    await h.select('One', 'First text.');
    await h.copy();
    await h.select('Two');
    await h.key('Home');
    await h.paste();
    const b = await h.blocks();
    return (
      b.slice(-7, -1).join() ===
        'heading:One,paragraph:First text.,heading:One,paragraph:First text.,heading:Two,paragraph:Second text.' || b
    );
  },
  '[FF1] in a book that shows one chapter, Ctrl+End and Ctrl+Home go to the ends of the chapter': async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), BOOK);
    await h.wait(1500);
    await h.select('Control');
    await h.wait(300);
    const at = () => h.page.evaluate(() => __app.view.state.selection.$from.parent.textContent.slice(0, 12));
    await h.key('Control+End');
    const end = await at();
    // This chapter ends with an equation, so its end is a new empty line behind it.
    const back = await h.page.evaluate(() => {
      const d = __app.view.state.doc;
      let t = '';
      d.forEach((n, _o, i) => {
        if (n.attrs.latex === 'c=d') t = d.child(i + 1).type.name + d.child(i + 1).content.size;
      });
      return t;
    });
    await h.key('Control+Home');
    const top = await at();
    return (end === '' && back === 'paragraph0' && top === 'Control') || { end, top, back };
  },
  '[GG1] a Part of a book is a Part again after a look at a journal': async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), BOOK);
    await h.wait(1500);
    const parts = () =>
        h.page.evaluate(() => {
          let n = 0;
          __app.view.state.doc.forEach((x) => {
            if (x.attrs.style === 'part') n++;
          });
          return n;
        }),
      a = await parts();
    await h.page.click('.tab:has-text("Layout")');
    for (const v of ['tie', 'book']) {
      await h.page.selectOption('select[aria-label="Journal"]', v);
      await h.wait(500);
    }
    const b = await parts();
    return (a === 1 && b === 1) || { a, b };
  },
  ...Object.fromEntries(
    [
      ['equations, as Word reads them', (o) => /<m:oMath|<math/.test(o['text/html'])],
      ['the picture', (o) => /<img[^>]+src=/.test(o['text/html'])],
      [
        'the numbers of references and equations',
        (o) => {
          const t = o['text/html'].replace(/<[^>]+>/g, '');
          return /steady state \(1\) gives/.test(t) && /Fig\.\s*1 is drawn from \(2\)/.test(t);
        },
      ],
      [
        'the displayed equations and numbers as plain text',
        (o) => /Delta i_L|Δi/.test(o['text/plain']) && /steady state \(1\) gives/.test(o['text/plain']),
      ],
    ].map(([n, right]) => [
      `[MM1] a passage copied for Word holds ${n}`,
      async (h) => {
        await h.select('The averaged', 'three switching frequencies.');
        await h.copy();
        await h.wait(300);
        const o = await h.page.evaluate(async () => {
          const o = {};
          for (const i of await navigator.clipboard.read())
            for (const t of i.types) o[t] = await (await i.getType(t)).text();
          return o;
        });
        return right(o) || (o['text/plain'] ?? '').slice(0, 200);
      },
    ]),
  ),
  ...Object.fromEntries(
    ['pasted', 'a word typed', 'Enter', 'Delete'].map((then) => [
      `[OO1] a heading and its text cut before an equation, then ${then}`,
      async (h) => {
        await h.paper(['p Start.', 'h One', 'p First text.', 'p After.']);
        await h.page.evaluate(() => {
          const v = __app.view;
          let at = -1;
          v.state.doc.forEach((x, o) => {
            if (x.textContent === 'After.') at = o;
          });
          v.dispatch(v.state.tr.insert(at, __app.schema.nodes.equation.create({ id: 'e9', latex: 'x=y' })));
        });
        await h.wait(150);
        const a = await h.blocks();
        await h.select('One', 'First text.');
        await h.cut();
        if (then === 'pasted') await h.paste();
        else if (then === 'a word typed') await h.type('word');
        else await h.key(then);
        const b = await h.blocks();
        return (
          (then === 'pasted'
            ? JSON.stringify(a) === JSON.stringify(b)
            : then === 'Delete' || b.some((x) => x.startsWith('equation'))) || b
        );
      },
    ]),
  ),
  '[VV5] the same words pasted here have plain spaces again': async (h) => {
    await h.select('averaged inductor', 'buck');
    await h.copy();
    await h.select('Use File');
    await h.paste();
    const b = (await h.blocks()).filter((x) => /averaged inductor/.test(x));
    return (b.length === 2 && !/\u00a0/.test(b.join()) && /capacitor voltage .* of a buck/.test(b[1])) || b;
  },
  ...Object.fromEntries(
    [
      [
        '[VV1] headings copied for Word keep their numbers, abstract and index terms their first words',
        null,
        (t) =>
          [/II\.\s*Equations/i, /A\.\s*A Converter Model/, /Abstract/, /Index Terms/]
            .filter((r) => !r.test(t))
            .join(' '),
      ],
      [
        '[VV2] part of one paragraph copied for Word has no paragraph around it',
        ['averaged inductor', 'capacitor voltage'],
        (_t, h) =>
          /^\s*(?:<html[^>]*>\s*)?(?:<body[^>]*>\s*)?(?:<!--StartFragment-->)?\s*<p\b/.test(h)
            ? 'a <p> is around it'
            : '',
      ],
      [
        '[VV5] words with an equation in them carry no form that breaks a sentence of Word, and keep the space behind it',
        ['averaged inductor', 'buck'],
        (_t, h) =>
          /\[if|<m:oMath/.test(h)
            ? 'the form of whole paragraphs'
            : (h.match(/<\/math><\/span><span data-sp[^>]*>(&nbsp;|\u00a0)</g) ?? []).length === 2
              ? ''
              : 'the space is gone',
      ],
      [
        '[VV4] captions copied for Word name the font in a <p> or <span>, as Word passes over the style of a <figcaption>',
        null,
        (_t, h) =>
          [...h.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/g)].every((m) =>
            /<(p|span|font)\b[^>]*Times/i.test(m[1]),
          )
            ? ''
            : 'only the figcaption names it',
      ],
      [
        '[VV6] captions copied for Word name their size next to their font, or Word takes 11 pt',
        null,
        (_t, h) => {
          const c = [...h.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/g)];
          return c.length && c.every((m) => /<(p|span|font)\b[^>]*font-size/i.test(m[1])) ? '' : 'no size';
        },
      ],
      [
        '[VV7] one whole paragraph, copied without the next one, has no paragraph around it: it breaks a sentence of Word',
        ['The averaged inductor', 'satisfy'],
        (_t, h) => (/<p\b/.test(h.replace(/<m:oMath[\s\S]*?<\/m:oMath>/g, '')) ? 'a <p> is around it' : ''),
      ],
      [
        '[VV3] the text copied for Word names its font',
        null,
        (_t, h) => (/font-family:[^;>]*Times/i.test(h.replace(/<m:oMath[\s\S]*?<\/m:oMath>/g, '')) ? '' : 'no font'),
      ],
    ].map(([n, span, wrong]) => [
      n,
      async (h) => {
        if (span) await h.select(...span);
        else {
          await h.select('averaged');
          await h.key('Control+a');
        }
        await h.copy();
        await h.wait(500);
        const x = await h.page.evaluate(async () => {
          for (const i of await navigator.clipboard.read())
            if (i.types.includes('text/html')) return (await i.getType('text/html')).text();
          return '';
        });
        return !x
          ? 'nothing copied'
          : wrong(
              x
                .replace(/<!--[\s\S]*?-->/g, '')
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' '),
              x,
            ) || true;
      },
    ]),
  ),
  '[WW1] a word dragged with a quick move of the mouse goes along': async (h) => {
    const at = (t, k) =>
      h.page.evaluate(
        ([t, k]) => {
          let r;
          __app.view.state.doc.descendants((n, o) => {
            if (!r && n.isText && n.text.includes(t)) r = __app.view.coordsAtPos(o + n.text.indexOf(t) + k);
          });
          return [r.left, (r.top + r.bottom) / 2];
        },
        [t, k],
      );
    const a = await at('averaged', 3),
      b = await at('starts with', 0);
    await h.page.mouse.dblclick(...a);
    await h.wait(700);
    await h.page.mouse.move(...a);
    await h.page.mouse.down();
    await h.wait(60);
    await h.page.mouse.move(a[0] + 3, a[1]);
    await h.page.mouse.move(...b, { steps: 12 });
    await h.page.mouse.up();
    await h.wait(300);
    const t = await h.text();
    return /paragraph averaged starts with/.test(t) || 'not moved';
  },
  '[RP1] a sentence copied, its reference corrected, then pasted: still one reference': async (h) => {
    await h.page.evaluate(
      (b) => __app.open(new File([b], 'a.tex')),
      CITED('A claim \\cite{q} here.\n\nOwn words.', true),
    );
    await h.wait(900);
    await h.select('A claim', 'here.');
    await h.key('Control+c');
    await h.endOf('Work Q');
    await h.page.keyboard.type(' Page 3.');
    await h.endOf('Own words');
    await h.paste();
    const r = (await h.refs()).map((x) => x[1]);
    return r.length === 1 || r;
  },
  '[RP2] a sentence pasted from another paper and rejected: its reference leaves the list again': async (h) => {
    await h.page.evaluate((b) => __app.open(new File([b], 'a.tex')), CITED('A claim \\cite{q} here.', true));
    await h.wait(900);
    await h.select('A claim', 'here.');
    await h.key('Control+c');
    await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), CITED('Own words.', false));
    await h.wait(900);
    await h.track();
    await h.endOf('Own words');
    await h.paste();
    const a = await h.refs();
    if (a.length !== 1) return { 'the test itself': a };
    await h.all('Reject');
    const r = await h.refs();
    return r.length === 0 || r;
  },
  '[RP3] a sentence from another paper that cites part II under the key of our part I: both references stay': async (
    h,
  ) => {
    const two = (n, w) =>
      CITED(w, true).replace(
        'Q. Author, Work Q, 2020.',
        `Q. Author, “Control of a converter, Part ${n},” IEEE Trans. Tests, vol. 35, no. 4, pp. ${n === 'I' ? '100--110' : '111--120'}, Apr. 2020.`,
      );
    await h.page.evaluate((b) => __app.open(new File([b], 'a.tex')), two('II', 'A claim \\cite{q} here.'));
    await h.wait(900);
    await h.select('A claim', 'here.');
    await h.key('Control+c');
    await h.page.evaluate((b) => __app.open(new File([b], 'b.tex')), two('I', 'Own words \\cite{q} end.'));
    await h.wait(900);
    await h.endOf(' end.');
    await h.paste();
    const r = (await h.refs()).map((x) => x[1]);
    return (r.length === 2 && /Part II,/.test(r.join())) || r;
  },
});
