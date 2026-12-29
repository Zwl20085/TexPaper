// Runs the steps of a tests/regress-*.mjs file, each in a page of its own. A step is named after the problems in
// tests/regressions*.json that it guards. A problem marked "open" there may still fail; once it passes, the run says so.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { serve } from '../e2e.mjs';

const dir = path.resolve(import.meta.dirname, '..');
export const problems = readdirSync(dir)
  .filter((f) => /^regressions.*\.json$/.test(f))
  .flatMap((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
const open = new Set(problems.filter((p) => p.open).map((p) => p.id)),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** What a step can do with its page. */
function hands(page) {
  const h = {
    page,
    wait,
    key: async (...k) => {
      for (const x of k) {
        await page.keyboard.press(x);
        await wait(60);
      }
    },
    type: (t) => page.keyboard.type(t),
    /** Cut, copy and paste with the real clipboard. */
    cut: async () => {
      await h.key('Control+x');
      await wait(150);
    },
    copy: async () => {
      await h.key('Control+c');
      await wait(150);
    },
    paste: async () => {
      await h.key('Control+v');
      await wait(250);
    },
    pasteHtml: async (html) => {
      await page.evaluate((html) => {
        const t = new DataTransfer();
        t.setData('text/html', html);
        __app.view.dom.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }),
        );
      }, html);
      await wait(300);
    },
    /** Selects from `a` to the end of `b`; without `b`, puts the cursor before `a`. The n-th place counts from 0. */
    select: (a, b, n = 0) =>
      page.evaluate(
        ([a, b, n]) => {
          const v = __app.view,
            S = Object.getPrototypeOf(v.state.selection.constructor),
            spots = [];
          const find = (t, end, n) => {
            let k = 0,
              r = -1;
            v.state.doc.descendants((x, o) => {
              if (r >= 0 || !x.isTextblock) return;
              let s = '';
              x.forEach((c) => {
                s += c.isText ? c.text : '\uffff'.repeat(c.nodeSize);
              });
              const i = s.indexOf(t);
              if (i >= 0 && k++ === n) r = o + 1 + i + (end ? t.length : 0);
            });
            if (r < 0) throw new Error(`"${t}" is not in the paper`);
            return r;
          };
          const x = find(a, false, n),
            y = b === undefined ? x : find(b, true, n);
          v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: x, head: y })));
          v.focus();
        },
        [a, b, n],
      ),
    endOf: async (t, n) => {
      await h.select(t, t, n);
      await h.key('ArrowRight', 'End');
    },
    triple: (t) =>
      page
        .locator('.doc')
        .locator('p, h2, h3, h4, .bibitem, figcaption')
        .filter({ hasText: t })
        .first()
        .click({ clickCount: 3 }),
    /** The mouse goes from one text to another with the button down. */
    sweep: async (a, b, at = 1) => {
      const p = async (t) =>
        page.evaluate(
          ([t, at]) => {
            const v = __app.view;
            let r = -1;
            v.state.doc.descendants((n, o) => {
              if (r < 0 && n.isTextblock && n.textContent.includes(t)) r = o + 1 + n.textContent.indexOf(t) + at;
            });
            const c = v.coordsAtPos(r);
            return [c.left, (c.top + c.bottom) / 2];
          },
          [t, at],
        );
      const x = await p(a),
        y = await p(b);
      await page.mouse.move(...x);
      await page.mouse.down();
      await page.mouse.move((x[0] + y[0]) / 2, (x[1] + y[1]) / 2, { steps: 8 });
      await page.mouse.move(...y, { steps: 8 });
      await page.mouse.up();
      await wait(80);
    },
    json: () => page.evaluate(() => JSON.stringify(__app.view.state.doc.toJSON())),
    /** The letters of the paper without those that are struck, in order, and what else it holds. */
    text: () =>
      page.evaluate(() => {
        let s = '';
        __app.view.state.doc.check();
        __app.view.state.doc.descendants((n) => {
          if (n.isText && !n.marks.some((m) => m.type.name === 'del')) s += n.text;
          if (n.isTextblock) s += ' ';
        });
        return s.replace(/\s+/g, ' ').trim();
      }),
    sum: () =>
      page.evaluate(() => {
        const c = {};
        let s = '';
        __app.view.state.doc.check();
        __app.view.state.doc.descendants((n) => {
          if (n.isText) s += n.text;
          else if (n.isAtom || /^(figure|table_block|nomenclature)$/.test(n.type.name))
            c[n.type.name] = (c[n.type.name] ?? 0) + 1;
        });
        return [...s.replace(/\s/g, '')].sort().join('') + JSON.stringify(Object.entries(c).sort());
      }),
    blocks: () =>
      page.evaluate(() => {
        const o = [];
        __app.view.state.doc.forEach((n) => o.push(`${n.type.name}:${n.textContent}`));
        return o;
      }),
    refs: () =>
      page.evaluate(() => {
        const o = [];
        __app.view.state.doc.descendants((n) => {
          if (n.type.name === 'bibitem') o.push([n.attrs.id, n.textContent]);
        });
        return o;
      }),
    tex: () =>
      page.evaluate(
        () => __app.toLatex(__app.view.state.doc).tex,
      ) /** References and citations that point at nothing. */,
    lost: async () => ((await h.tex()).split('begin{document}')[1].match(/\\lostref|\?\?|\[\?\]/g) ?? []).length,
    built: async () => {
      await wait(900);
      await page.waitForFunction(
        () => {
          const t = document.querySelector('.build').textContent;
          return t && !/Building/.test(t);
        },
        null,
        { timeout: 40000 },
      );
      return page.textContent('.build');
    },
    track: async () => {
      await page.click('.top .pill:has-text("Track Changes")');
      await page.waitForSelector('.top .pill:has-text("Track Changes: on")');
    },
    all: async (what) => {
      await page.click('.tab:has-text("Review")');
      const b = page.locator(`.pane:not([hidden]) button[aria-label="${what} all"]`);
      if (await b.isDisabled()) return;
      await b.click();
      await wait(200);
      const d = page.locator('dialog[open] .primary');
      if (await d.count()) await d.click();
      await wait(300);
    },
    /** A paper from a few words for each block: "h Title", "p Text", "- item", "t a|b/c|d", "n sym=meaning/sym=meaning", "f caption", "e latex". */
    paper: async (lines, refs = [], more = {}) => {
      await page.evaluate(
        async ([lines, refs, more]) => {
          const S = __app.schema,
            N = S.nodes,
            t = (x) => (x ? S.text(x) : null),
            P = (x) => N.paragraph.create(null, t(x)),
            cell = (x) => N.table_cell.create({ align: 'left' }, P(x));
          let k = 0;
          const make = {
            h: (x) => N.heading.create({ level: 1, id: `sec:${++k}` }, t(x)),
            p: P,
            '-': (x) =>
              N.bullet_list.create(
                null,
                x.split('/').map((y) => N.list_item.create(null, P(y))),
              ),
            t: (x) =>
              N.table_block.create({ id: `tab:${++k}` }, [
                N.caption.create(null, t(`Table ${k} caption`)),
                N.table.create(
                  null,
                  x.split('/').map((r) => N.table_row.create(null, r.split('|').map(cell))),
                ),
              ]),
            n: (x) =>
              N.nomenclature.create(
                { kind: 'symbols' },
                N.table.create(
                  null,
                  x.split('/').map((r) => N.table_row.create(null, r.split('=').map(cell))),
                ),
              ),
            f: (x) => N.figure.create({ id: `fig:${++k}`, images: [] }, N.caption.create(null, t(x))),
            e: (x) => N.equation.create({ id: `eq:${++k}`, latex: x, numbered: true }),
          };
          await __app.setDoc(
            N.doc.create(null, [
              N.title.create(null, t(more.title ?? 'The title')),
              N.authors.create(null, t('A. Author')),
              N.thanks.create(null, P('First footnote.')),
              N.abstract.create(null, t('The abstract.')),
              N.keywords.create(null, t('one, two')),
              ...lines.map((l) => make[l[0]](l.slice(2))),
              N.bibliography.create(
                null,
                refs.map(([id, x]) => N.bibitem.create({ id }, t(x))),
              ),
            ]),
          );
        },
        [lines, refs, more],
      );
      await wait(700);
    },
  };
  return h;
}
/** Each step gives true, or what it saw instead. */
export async function run(steps) {
  const s = serve(),
    part = process.argv[2] ?? '',
    only = new RegExp(/[\\/]/.test(part) ? '' : part),
    queue = Object.entries(steps).filter(([n]) => only.test(n));
  /* all.mjs gives a folder, not a part of a name */ if (!queue.length) {
    console.log(`FAIL no step is called ${part}`);
    process.exit(1);
  }
  let failed = 0;
  const still = new Set(),
    seen = new Set();
  await Promise.all(
    [1, 2, 3, 4].map(async () => {
      // A browser for each: pages of one browser share their clipboard.
      const browser = await chromium.launch({
        executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
        args: ['--no-sandbox'],
      });
      for (let x = queue.shift(); x; x = queue.shift()) {
        const [name, step] = x,
          ids = [...name.matchAll(/\[(\w+)\]/g)].map((m) => m[1]);
        const context = await browser.newContext({
            viewport: { width: 1500, height: 950 },
            permissions: ['clipboard-read', 'clipboard-write'],
          }),
          page = await context.newPage(),
          errors = [];
        page.setDefaultTimeout(8000);
        page.on('pageerror', (e) => errors.push(e.message));
        let r;
        try {
          await page.goto(s.url);
          await page.waitForSelector('body[data-ready]', { timeout: 30000 });
          await wait(500);
          await page.bringToFront();
          r = await step(hands(page));
          if (errors.length) r = `page error: ${errors[0]}`;
        } catch (e) {
          r = `stopped: ${e.message.split('\n')[0]}`;
        }
        const known = ids.some((i) => open.has(i));
        for (const i of ids) {
          seen.add(i);
          if (r !== true) still.add(i);
        }
        if (r !== true && !known) failed++;
        console.log(
          r === true
            ? `ok    ${name}`
            : `${known ? 'OPEN' : 'FAIL'}  ${name} → ${(JSON.stringify(r) ?? 'nothing').slice(0, 400)}`,
        );
        await context.close();
      }
      await browser.close();
    }),
  );
  s.close();
  if (only.source === '.')
    for (const i of seen)
      if (open.has(i) && !still.has(i)) console.log(`${i} is right now: take "open" away in tests/regressions*.json`);
  console.log(failed ? `${failed} failed` : 'all right');
  process.exit(failed ? 1 : 0);
}
