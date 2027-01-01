// Problems found by drafting, in saving, the backup file, journals and the Word file: node tests/regress-files.mjs. Run `npm run build` first. ONLY=a1,a2 runs single steps.
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  start,
  step,
  done,
  p,
  h,
  raw,
  ref,
  table,
  fig,
  put,
  ev,
  body,
  type,
  K,
  W,
  caret,
  end,
  choose,
  tab,
  btn,
  tex,
  text,
  word,
  picture,
  toast,
  menu,
  build,
} from './regress-lib.mjs';
const { page, browser, url } = await start();
void body;
const texts = (q) => q.evaluate(() => __app.view.state.doc.textContent),
  open = async (c) => {
    const q = await c.newPage();
    await q.goto(url);
    await q.waitForSelector('body[data-ready]');
    return q;
  };
const typeIn = (q, x) =>
  q.evaluate((x) => {
    const v = __app.view;
    v.dispatch(v.state.tr.insertText(x, 1));
  }, x);

await step('[a1] an idle second window does not overwrite newer words', async () => {
  const c = await browser.newContext();
  const a = await open(c);
  await typeIn(a, 'First. ');
  await a.waitForTimeout(1200);
  const b = await open(c);
  await typeIn(b, 'Newer words. ');
  await b.waitForTimeout(1200);
  await a.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
  await a.waitForTimeout(500);
  await b.reload();
  await b.waitForSelector('body[data-ready]');
  assert.match(await texts(b), /Newer words/);
  await c.close();
});
await step('[a2] words typed just before a reload are kept', async () => {
  const c = await browser.newContext();
  const a = await open(c);
  await typeIn(a, 'Quick words. ');
  await a.reload();
  await a.waitForSelector('body[data-ready]');
  assert.match(await texts(a), /Quick words/);
  await c.close();
});
await step('[a36] a screenshot with an alpha channel is stored without it', async () => {
  const n = await picture('shot.png');
  const kind = await ev((n) => {
    const a = __app.assets.get(n);
    return [a.data[1], a.data[25]];
  }, n);
  assert.deepEqual(kind, [0x50, 2]);
});
await step('[a27] pictures do not travel to the LaTeX worker again at each build', async () => {
  const n = await picture('big.png', 1200, 800);
  await put([p('Text'), fig('fig:b', 'Big', [n])]);
  await build();
  await ev(() => {
    window.sent = 0;
    const f = Worker.prototype.postMessage;
    window.was = f;
    Worker.prototype.postMessage = function (m, ...r) {
      for (const x of m?.files ?? []) window.sent += x.data?.length ?? 0;
      return f.call(this, m, ...r);
    };
  });
  await caret('Text');
  await type(' more');
  await build();
  const sent = await ev(() => {
    Worker.prototype.postMessage = window.was;
    return window.sent;
  });
  assert.equal(sent, 0);
});

// ---------- the backup file; the browser's own folder stands for the one the author picks ----------
const files = () =>
  ev(async () => {
    const o = [];
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(window.bk, { create: true });
    for await (const [k, x] of d.entries())
      if (x.kind === 'file') {
        const s = await (await x.getFile()).text(),
          b = __app.readBackup(s),
          texts = [];
        let bad = 0;
        for (const q of b.points)
          try {
            texts.push((await q.doc()).textContent);
          } catch {
            bad++;
          }
        o.push({ k, size: s.length, texts, bad, assets: b.assets.map((a) => a.name) });
      }
    return o;
  });
let nth = 0;
const backup = async () => {
    await ev((n) => {
      window.bk = `bk${n}`;
      window.showDirectoryPicker = async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(window.bk, { create: true });
    }, ++nth);
    await ev(() => __app.recorder.choose());
  },
  settle = () => ev(() => __app.recorder.settle()),
  off = () => ev(() => __app.recorder.stop());
const old = () =>
    ev(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(window.bk);
      for await (const [k, x] of d.entries()) return [k, await (await x.getFile()).text()];
    }),
  over = (k, s) =>
    ev(
      async ([k, s]) => {
        const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(window.bk);
        const f = await (await d.getFileHandle(k, { create: true })).createWritable();
        await f.write(s);
        await f.close();
      },
      [k, s],
    );
const line = async (x) => {
  await type(x);
  await W(1400);
};
/** Pictures that do not compress, about 15 MB each. The same ones in each run. */
const noise = (count) =>
  ev(async (count) => {
    const c = document.createElement('canvas');
    c.width = 2600;
    c.height = 2000;
    const g = c.getContext('2d'),
      d = g.createImageData(2600, 2000),
      out = [];
    let x = 2463534242;
    for (let k = 0; k < count; k++) {
      for (let i = 0; i < d.data.length; i += 4) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        d.data[i] = x & 255;
        d.data[i + 1] = (x >> 8) & 255;
        d.data[i + 2] = (x >> 16) & 255;
        d.data[i + 3] = 255;
      }
      g.putImageData(d, 0, 0);
      out.push(await __app.assets.add(await new Promise((o) => c.toBlob(o)), `noise${k}.png`));
    }
    return out;
  }, count);
await step('[a50] large pictures do not start a new backup file again and again', async () => {
  const n = await noise(4);
  await put([p('Text'), ...n.map((x, i) => fig(`fig:${i}`, `Noise ${i}`, [x]))]);
  await backup();
  await caret('Text');
  for (let i = 0; i < 3; i++) {
    await line(` words${i}`);
    await settle();
  }
  const f = await files();
  assert.ok(f[0].size > 60e6, `the pictures are too small for this test: ${f[0].size}`);
  assert.equal(f.length, 1);
  await off();
});
await step('[a51] after a failed write the backup tries again by itself', async () => {
  await put([p('Start.')]);
  await backup();
  await settle();
  await ev(() => {
    const P = FileSystemWritableFileStream.prototype;
    window.w0 = P.write;
    P.write = () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
  });
  await type(' While full.');
  await W(4500);
  await ev(() => {
    FileSystemWritableFileStream.prototype.write = window.w0;
  });
  for (let i = 0; i < 30; i++) {
    await W(500);
    if ((await files())[0]?.texts.some((x) => /While full/.test(x))) {
      await off();
      return;
    }
  }
  assert.fail('nothing written 15 s after there was room again');
});
await step('[a52] a picture pasted just before another paper opens is in the backup of its own paper', async () => {
  await put([p('First paper.')]);
  await backup();
  const n = await picture('mine.png');
  await ev((n) => {
    const v = __app.view,
      S = __app.schema.nodes;
    let e = 0;
    v.state.doc.forEach((x, q) => {
      if (x.type.name === 'bibliography') e = q;
    });
    v.dispatch(
      v.state.tr.insert(
        e,
        S.figure.create({ id: 'fig:m', images: [{ asset: n, width: 1, sub: '' }] }, S.caption.create()),
      ),
    );
  }, n);
  await menu('New');
  await W(1500);
  await settle();
  const f = (await files()).find((x) => x.texts.some((y) => /First paper/.test(y)));
  assert.ok(f?.assets.includes(n), JSON.stringify(f?.assets));
  await off();
});
await step('[a53] the backup holds the pictures that earlier versions need', async () => {
  const n = await picture('early.png');
  await put([p('Text'), fig('fig:e', 'Early', [n])]);
  await W(1400);
  await ev(() => {
    const v = __app.view;
    let q = -1;
    v.state.doc.forEach((x, o) => {
      if (x.type.name === 'figure') q = o;
    });
    v.dispatch(v.state.tr.delete(q, q + v.state.doc.nodeAt(q).nodeSize));
  });
  await W(1500);
  await backup();
  await settle();
  assert.ok((await files())[0].assets.includes(n));
  await off();
});
await step('[a54] an older copy put back by a sync program is filled up again', async () => {
  await put([p('Start.')]);
  await backup();
  await line(' One.');
  await settle();
  const [k, s] = await old();
  await line(' Two.');
  await line(' Three.');
  await settle();
  await over(k, s);
  await line(' Four.');
  await settle();
  const f = (await files())[0];
  assert.equal(f.bad, 0);
  assert.match(f.texts.at(-1), /One\. Two\. Three\. Four\./);
  assert.ok(
    f.texts.some((x) => /Two\.$/.test(x)),
    'the state after Two is missing',
  );
  await off();
});
await step('[a62] a copy that is cut off is repaired', async () => {
  await put([p('Start.')]);
  await backup();
  await line(' One.');
  await line(' Two.');
  await settle();
  const [k, s] = await old();
  await over(k, s.slice(0, -30));
  await line(' Three.');
  await line(' Four.');
  await settle();
  const f = (await files())[0];
  assert.equal(f.bad, 0);
  assert.match(f.texts.at(-1), /Four\./);
  await off();
});
await step('[a55] version history opens quickly with large pictures', async () => {
  const n = await noise(4);
  await put([p('Text'), ...n.map((x, i) => fig(`fig:${i}`, `Noise ${i}`, [x]))]);
  await W(3000);
  const t0 = Date.now();
  await menu('Version history');
  await page.waitForSelector('dialog .v');
  assert.ok(Date.now() - t0 < 2500, `${Date.now() - t0} ms`);
  await K('Escape');
});
await step('[a98] a file that cannot be written is reported, and no copy goes to the downloads', async () => {
  await put([p('Text')]);
  await ev(() => {
    window.full = false;
    const f = {
      name: 'mine.texpaper',
      getFile: async () => ({ lastModified: 0 }),
      createWritable: async () => {
        if (window.full) throw new DOMException('no', 'NoModificationAllowedError');
        return { write: async () => {}, close: async () => {} };
      },
    };
    window.showSaveFilePicker = async () => f;
  });
  let got = 0;
  const on = () => got++;
  page.on('download', on);
  await K('Control+s');
  await W(600);
  await ev(() => {
    window.full = true;
  });
  await K('Control+s');
  await W(900);
  page.off('download', on);
  assert.match(await toast(), /Not saved/);
  assert.equal(got, 0);
  await ev(() => document.querySelectorAll('.toast').forEach((x) => x.remove()));
});

// ---------- journals ----------
await step('[a67] a header typed by the author stays when a journal is chosen', async () => {
  await put([p('Text')], { attrs: { journal: 'MY LAB REPORT' } });
  await tab('Layout');
  await choose('Journal', 'tie');
  await choose('Journal', '');
  assert.equal(await ev(() => __app.view.state.doc.attrs.journal), 'MY LAB REPORT');
});
await step('[a78] the header of a journal goes when another is chosen', async () => {
  await put([p('Text')]);
  await tab('Layout');
  await choose('Journal', 'tmech');
  assert.match(await ev(() => __app.view.state.doc.attrs.journal), /MECHATRONICS/i);
  await choose('Journal', 'tie');
  assert.match(await ev(() => __app.view.state.doc.attrs.journal), /INDUSTRIAL ELECTRONICS/i);
});
await step('[a79] the author’s place for the page number comes back', async () => {
  await put([p('Text')], { attrs: { layout: { pageNum: 'footer' } } });
  await tab('Layout');
  await choose('Journal', 'tie');
  await choose('Journal', '');
  assert.equal(await ev(() => __app.view.state.doc.attrs.layout.pageNum), 'footer');
});
await step('[a80] the Word button says so when its part of the program cannot be loaded', async () => {
  const c = await browser.newContext();
  await c.route(/assets\/export[^/]*\.js/, (r) => r.abort());
  const q = await open(c);
  await q.click('.pane:not([hidden]) button:has-text("Word")');
  await q.waitForFunction(
    () =>
      [...document.querySelectorAll('.toast,dialog[open]')].some((x) =>
        /updated|connection|did not work/i.test(x.innerText),
      ),
    null,
    { timeout: 9000 },
  );
  await c.close();
});

// ---------- the Word file ----------
await step('[a37] headers alternate in the PDF as in Word', async () => {
  await put([p('Text')], { attrs: { running: 'DOE et al.: MADE-UP PAPER' } });
  assert.match(await ev(() => __app.toLatex(__app.view.state.doc).tex), /twoside/);
  const w = await word();
  const all = (await Promise.all(w.names.filter((x) => /header_\w+\.xml$/.test(x)).map(w.file))).join('');
  assert.match(all, /DOE et al/);
});
await step('[a60] a very long algorithm is reported', async () => {
  await put([
    p('Text'),
    raw(
      `\\begin{algorithm}\n\\caption{Long}\n\\begin{algorithmic}\n${Array.from({ length: 95 }, (_, i) => `\\STATE $x_{${i}} \\leftarrow ${i}$`).join('\n')}\n\\end{algorithmic}\n\\end{algorithm}`,
    ),
  ]);
  assert.match((await build(null)).status, /too tall/);
});
await step('[a63] a wide figure written in LaTeX becomes a picture in Word', async () => {
  await put([
    p('Text'),
    raw(
      '\\begin{figure*}\n\\centering\n\\fbox{\\parbox{0.8\\textwidth}{Drawn wide box}}\n\\caption{A drawing}\n\\label{fig:draw}\n\\end{figure*}',
    ),
  ]);
  await build();
  const w = await word();
  assert.doesNotMatch(w.xml.replace(/descr="[^"]*"/g, ''), /\\parbox/);
  assert.match(w.xml, /<pic:pic|<w:drawing/);
});
/** Two floats at the same edge need a page between them, or Word sets one over the other. Seven wide floats close together: the text between two at the same edge was 2000 characters with the fault and is 4000 without; other floats fill the rest of that page. */
await step('[a68] wide figures and tables do not share a place in Word', async () => {
  const n = await picture('w.png', 1600, 500),
    L =
      'The converter keeps soft switching over the full load range and the measured waveforms agree with the analysis. ',
    body = [];
  for (let i = 0; i < 26; i++) {
    body.push(p(L.repeat(9)));
    if (i > 6 && i < 14)
      body.push(
        i % 3
          ? fig(`fig:${i}`, `Wide ${i}`, [n], true)
          : table(
              [
                ['a', 'b'],
                ['1', '2'],
              ],
              `tab:${i}`,
              `Wide ${i}`,
              { wide: true },
            ),
      );
  }
  await put(body, { attrs: { layout: { floats: 'top' } } });
  await build();
  const { xml } = await word(),
    last = {},
    near = [];
  let chars = 0,
    floats = 0;
  for (const m of xml.matchAll(/<w:tblpPr[^>]*w:tblpYSpec="(\w+)"[^>]*>|<w:t(?: [^>]*)?>([^<]*)/g)) {
    if (!m[1]) {
      chars += m[2].length;
      continue;
    }
    floats++;
    if (m[1] in last && chars - last[m[1]] < 3500) near.push(`${m[1]}: ${chars - last[m[1]]} characters`);
    last[m[1]] = chars;
  }
  assert.equal(floats, 7);
  assert.deepEqual(near, []);
});
await step('[a74] an algorithm that cites an equation has no question marks in Word', async () => {
  const { eq } = await import('./regress-lib.mjs');
  await put([
    p('Text'),
    eq('a = b', 'eq:one'),
    raw(
      '\\begin{algorithm}\n\\caption{Search}\n\\begin{algorithmic}\n\\STATE start from (\\ref{eq:one})\n\\end{algorithmic}\n\\end{algorithm}',
    ),
  ]);
  await build();
  const w = await word();
  assert.doesNotMatch(JSON.stringify(w.warnings), /\?\?/);
  const log = await ev(() => JSON.stringify(__app.rawLog ?? ''));
  assert.match(log, /Output written/);
  assert.doesNotMatch(log, /Reference `eq:one' on page/);
});
void JSZip;
void h;
void ref;
void end;
void btn;
void tex;
void text;
await done();
