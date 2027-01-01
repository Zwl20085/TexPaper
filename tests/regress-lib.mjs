// What the regress-*.mjs files share. Each step starts from a small new paper, and its name starts with the number of the problem.
import { fileDo } from './file-menu.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { serve, launch } from './e2e.mjs';
const list = path.join(import.meta.dirname, 'regressions-attack.json');
let open = new Set();
try {
  open = new Set(
    JSON.parse(readFileSync(list, 'utf8'))
      .filter((x) => x.open)
      .map((x) => x.id),
  );
} catch {
  /* no list yet */
}
let failed = 0,
  page,
  s,
  browser,
  errors,
  n = 0;
const only = process.env.ONLY?.split(',');
export const say = (id, name, bad) => {
  const was = open.has(id);
  if (bad && !was) failed++;
  console.log(
    `${bad ? (was ? 'OPEN' : 'FAIL') : 'ok  '} [${id}] ${name}${bad ? `: ${bad}` : was ? ' (marked open, but it passes: take the mark away)' : ''}`,
  );
};
export async function start() {
  s = serve();
  ({ browser, page, errors } = await launch(s.url));
  page.setDefaultTimeout(8000);
  await page.evaluate(() => {
    window.TS = __app.view.state.selection.constructor;
  });
  return { page, browser, url: s.url, errors };
}
/** `f` returns nothing when all is well, or throws. */
export async function step(what, f) {
  const [, id, name] = /^\[(\w+)\] (.*)/s.exec(what);
  if (only && !only.includes(id)) return;
  n++;
  let bad = '';
  errors.length = 0;
  try {
    await put([p()]);
    await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error('no answer in 40 s')), 40000))]);
  } catch (e) {
    bad = String(e.message)
      .replace(/\u001b\[\d+m/g, '')
      .split('\n')
      .filter(Boolean)
      .slice(0, 6)
      .join(' ')
      .slice(0, 400);
  }
  if (await page.$('dialog[open]')) {
    await page.keyboard.press('Escape');
    await W(100);
    if (await page.$('dialog[open]')) {
      await page.reload();
      await page.waitForSelector('body[data-ready]');
      await page.evaluate(() => {
        window.TS = __app.view.state.selection.constructor;
      });
    }
  }
  say(id, name, bad);
}
export async function done() {
  await browser.close();
  s.close();
  console.log(`${n} steps, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
export const W = (ms) => page.waitForTimeout(ms);
// ---------- a paper, written down as plain data ----------
export const t = (text, ...marks) => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}),
});
const kids = (k) => k.filter((x) => x !== '').map((x) => (typeof x === 'string' ? t(x) : x)),
  node = (type, attrs, k) => ({ type, attrs, ...(k.length ? { content: kids(k) } : {}) });
export const p = (...k) => node('paragraph', {}, k),
  br = { type: 'hard_break' },
  im = (latex) => node('inline_math', { latex }, []),
  eq = (latex, id = 'eq:a', numbered = true) => node('equation', { latex, id, numbered }, []);
export const h = (text, id = 'sec:h', level = 1, style = 'num') => node('heading', { level, id, style }, [text]),
  raw = (latex) => node('raw_block', { latex }, []),
  ref = (target) => node('crossref', { target }, []),
  cite = (...ids) => node('citation', { ids }, []),
  fn = (text) => node('footnote', { text }, []);
export const li = (...k) =>
    node(
      'list_item',
      {},
      k.map((x) => (typeof x === 'string' ? p(x) : x)),
    ),
  ul = (...k) =>
    node(
      'bullet_list',
      {},
      k.map((x) => (typeof x === 'string' ? li(x) : x)),
    );
export const fig = (id, caption, images = [], wide = false) =>
  node(
    'figure',
    { id, images: images.map((x) => (typeof x === 'string' ? { asset: x, width: 1, sub: '' } : x)), wide },
    [node('caption', {}, [caption])],
  );
/** Cells are texts or lists of blocks; the first row is the heading. */
export const table = (rows, id = 'tab:a', caption = 'Ratings', attrs = {}) =>
  node('table_block', { id, ...attrs }, [
    node('caption', {}, [].concat(caption)),
    node(
      'table',
      {},
      rows.map((r, i) =>
        node(
          'table_row',
          {},
          r.map((c) => node(i ? 'table_cell' : 'table_header', {}, typeof c === 'string' ? [p(c)] : c)),
        ),
      ),
    ),
  ]);
export const bib = (id, text) => node('bibitem', { id }, [text]);
/** The body of the paper, behind the front matter. */
export async function put(body, { refs = [], attrs = {}, title = 'Title', after = [], thanks = '' } = {}) {
  const doc = node('doc', attrs, [
    node('title', {}, [title]),
    node('authors', {}, ['A. Author']),
    node('thanks', {}, [p(thanks)]),
    node('abstract', {}, ['Abstract.']),
    node('keywords', {}, ['Words']),
    h('Introduction', 'sec:intro'),
    ...body,
    node('bibliography', {}, refs),
    ...after,
  ]);
  await page.evaluate(async (j) => {
    const d = __app.schema.nodeFromJSON(j);
    d.check();
    await __app.setDoc(d);
  }, doc);
  await W(30);
  await end();
}
export const ev = (f, a) => page.evaluate(f, a),
  json = () => ev(() => __app.view.state.doc.toJSON()),
  text = () => ev(() => __app.view.state.doc.textBetween(0, __app.view.state.doc.content.size, '\n', '*'));
/** The blocks of the body, one line each. */
export const body = () =>
  ev(() => {
    const o = [];
    __app.view.state.doc.forEach((n, _p, i) => {
      if (i > 5 && !/^(bibliography|biography)$/.test(n.type.name))
        o.push(`${n.type.name}: ${n.attrs.latex ?? n.textBetween(0, n.content.size, ' / ', '*')}`);
    });
    return o;
  });
export const end = () =>
  ev(() => {
    const v = __app.view;
    let e = 0;
    v.state.doc.forEach((n, p) => {
      if (n.type.name === 'bibliography') e = p;
    });
    const S = Object.getPrototypeOf(v.state.selection.constructor);
    v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(e), -1)));
    v.focus();
  });
/** The cursor behind, before or at the first place of a text; `offset` counts from its start. */
export const caret = (x, where = 'after') =>
  ev(
    ([x, w]) => {
      const v = __app.view;
      let q = -1;
      v.state.doc.descendants((n, pos) => {
        if (q < 0 && n.isText && n.text.includes(x)) q = pos + n.text.indexOf(x) + (w === 'after' ? x.length : 0);
      });
      if (q < 0) throw new Error(`no text ${x}`);
      const T = v.state.selection.constructor.create && v.state.selection.$head ? window.TS : 0;
      v.dispatch(v.state.tr.setSelection(T.create(v.state.doc, q)));
      v.focus();
    },
    [x, where],
  );
export const select = (a, b = a) =>
  ev(
    ([a, b]) => {
      const v = __app.view;
      let f = -1,
        g = -1;
      v.state.doc.descendants((n, pos) => {
        if (!n.isText) return;
        const i = n.text.indexOf(a),
          k = n.text.indexOf(b);
        if (f < 0 && i >= 0) f = pos + i;
        if (k >= 0 && f >= 0 && g < 0) g = pos + k + b.length;
      });
      if (f < 0 || g < 0) throw new Error(`no ${a} to ${b}`);
      v.dispatch(v.state.tr.setSelection(window.TS.create(v.state.doc, f, g)));
      v.focus();
    },
    [a, b],
  );
export const type = (x, delay = 0) => page.keyboard.type(x, { delay }),
  K = async (...k) => {
    for (const x of k) await page.keyboard.press(x);
    await W(40);
  };
export const tab = (x) => page.click(`.tab:text-is("${x}")`),
  btn = async (x) => {
    await page.click(`.pane:not([hidden]) button[aria-label="${x}"]`);
    await W(80);
  },
  choose = async (l, v) => {
    const named = `select[aria-label="${l}"]`,
      list = page.locator(`.pane:not([hidden]) ${named}`),
      // Wide system fonts fold a group of the ribbon, which a person then opens with its button.
      fold = page.locator('.pane:not([hidden]) .group.tight', { has: page.locator(named) }).locator('.fold'),
      folded = await fold.count();
    if (folded) await fold.click();
    await list.selectOption(v);
    if (folded) await fold.click();
    await W(150);
  },
  menu = async (x) => {
    await fileDo(page, x);
    await W(300);
  };
export const tex = () =>
  ev(() => {
    const x = __app.toLatex(__app.view.state.doc).tex;
    return x.slice(x.indexOf('\\maketitle'));
  });
/** Waits for the PDF of the newest text and gives the status line and the log. The PDF is there when it was made from the LaTeX of this moment. A book or a paper with a fault has other LaTeX; then the page's own clock counts: a build that is due begins within 1.2 s of the page's time, however busy the computer is. */
export async function build(want = /built in/) {
  const last = await ev(async () => {
    let last = '',
      still = 0;
    for (let i = 0; i < 1200; i++) {
      const x = document.querySelector('.build').textContent,
        busy = /Building|Updating/.test(x);
      still = x === last && !busy ? still + 1 : 0;
      last = x;
      if (still > 28 || (still > 2 && __app.build?.pdf && __app.build.tex === __app.toLatex(__app.view.state.doc).tex))
        return x;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    return `still at it: ${last}`;
  });
  if (want && !want.test(last)) throw new Error(`status: ${last}`);
  return { status: last, log: await ev(() => __app.build?.log ?? '') };
}
/** Saves and opens again. An open that fails leaves the old paper in place, which must not look like a good one. A .zip, so that old versions can read it too. */
export const openAgain = async () => {
  const ok = await ev(async () => {
    const was = __app.view.state.doc,
      z = await __app.toZip();
    await __app.open(new File([z], 'again.zip'));
    return __app.view.state.doc !== was;
  });
  await W(60);
  if (!ok) throw new Error('the saved paper did not open');
};
/** Saves and opens again; throws when the LaTeX or, unless told otherwise, the paper differs. */
export async function reopen(strict = true) {
  const at = () => ev(() => [__app.toLatex(__app.view.state.doc).tex, JSON.stringify(__app.view.state.doc.toJSON())]);
  const [a, x] = await at();
  await openAgain();
  const [b, y] = await at();
  if (a !== b) {
    const B = b.split('\n');
    throw new Error(
      `LaTeX differs after opening: ${JSON.stringify(
        a
          .split('\n')
          .map((l, i) => [l, B[i]])
          .find(([l, m]) => l !== m),
      )}`,
    );
  }
  if (strict && x !== y) {
    let i = 0;
    while (x[i] === y[i]) i++;
    throw new Error(
      `paper differs after opening: ${x.slice(Math.max(0, i - 40), i + 60)} | ${y.slice(Math.max(0, i - 40), i + 60)}`,
    );
  }
}
export const paste = async (html, plain = '') => {
  await ev(
    ([a, b]) => {
      const d = new DataTransfer();
      if (a) d.setData('text/html', a);
      d.setData('text/plain', b);
      document
        .querySelector('.doc')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    },
    [html, plain],
  );
  await W(250);
};
/** A made-up picture in the paper's store; gives its name. */
export const picture = (name = 'plot.png', w = 300, k = 200) =>
  ev(
    async ([n, w, k]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = k;
      const g = c.getContext('2d');
      g.fillStyle = '#8ac';
      g.fillRect(0, 0, w, k);
      g.fillStyle = '#134';
      g.fillRect(w / 4, k / 4, w / 2, 9);
      return __app.assets.add(await new Promise((o) => c.toBlob(o)), n);
    },
    [name, w, k],
  );
/** The Word file: the text of its main part, its other parts, and the notes. */
export async function word() {
  const r = await ev(async () => {
    const r = await __app.docx();
    let s = '';
    const u = r.blob;
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return { b: btoa(s), w: r.warnings };
  });
  const z = await JSZip.loadAsync(Buffer.from(r.b, 'base64'));
  return {
    xml: await z.file('word/document.xml').async('string'),
    names: Object.keys(z.files),
    file: (x) => z.file(x).async('string'),
    warnings: r.w,
  };
}
export const track = async (on = true) => {
  await tab('Review');
  const is = await page.isVisible('.status .build:has-text("Track Changes: on")');
  if (is !== on) await btn('Track Changes');
  await W(100);
};
export const all = async (yes) => {
  await tab('Review');
  await page.click(`button[aria-label="${yes ? 'Accept' : 'Reject'} all"]`);
  await page.click('dialog .primary');
  await W(120);
};
export const toast = () => ev(() => [...document.querySelectorAll('.toast')].map((x) => x.innerText).join(' | '));
