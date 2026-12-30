// Invert colours, in the right-click menu of a picture. Run after `npm run build`.
import { start, step, done, put, p, W, ev, fig, json, openAgain, reopen, build, word, tex } from './regress-lib.mjs';
const { page } = await start();
page.on('console', (m) => {
  if (process.env.LOUD) console.log('  ', m.text());
});
const must = (ok, what) => {
  if (!ok) throw new Error(what);
};
/** Adds a file to the paper's pictures and gives its name. */
const add = (name, text, type = 'image/svg+xml') =>
  ev(([n, t, y]) => __app.assets.add(new File([t], n, { type: y }), n), [name, text, type]);
/** A dark oscilloscope screen with a yellow wave: PNG or JPEG. */
const scope = (type = 'image/png', name = 'scope.png') =>
  ev(
    async ([type, n]) => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 240;
      const g = c.getContext('2d');
      g.fillStyle = '#000';
      g.fillRect(0, 0, 400, 240);
      g.fillStyle = '#ff0';
      g.fillRect(0, 100, 400, 20);
      return __app.assets.add(new File([await new Promise((o) => c.toBlob(o, type))], n), n);
    },
    [type, name],
  );
const images = async () => (await json()).content.filter((n) => n.type === 'figure').flatMap((n) => n.attrs.images);
/** Colours of a picture as it stands on the screen, at parts of its width and height. */
const colours = (name, ...at) =>
  ev(
    async ([n, at]) => {
      const i = new Image();
      i.src = __app.assets.url(n);
      await i.decode();
      const c = document.createElement('canvas');
      c.width = i.naturalWidth;
      c.height = i.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(i, 0, 0);
      return at.map(([x, y]) => [...g.getImageData(x * c.width, y * c.height, 1, 1).data].slice(0, 3));
    },
    [name, at],
  );
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 6);
const open = async (nth = 0) => {
  await page.locator('.fig .pic img').nth(nth).click({ button: 'right' });
  await page.waitForSelector('.menu.ctx', { timeout: 2000 });
};
const item = () => page.locator('.menu.ctx button', { hasText: 'Invert colours' });
const invert = async (nth = 0) => {
  const was = JSON.stringify(await images());
  await open(nth);
  await item().click();
  for (let i = 0; i < 200 && JSON.stringify(await images()) === was; i++) await W(50);
  await W(150);
  return images();
};
const info = (n) =>
  ev((n) => {
    const a = __app.assets.get(n);
    return (
      a && {
        mime: a.mime,
        w: a.w,
        h: a.h,
        orig: a.orig && {
          mime: a.orig.mime,
          text: a.orig.mime === 'image/svg+xml' ? new TextDecoder().decode(a.orig.data) : '',
        },
      }
    );
  }, n);
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200"><style>.w{stroke:#ff0;fill:none}</style><defs><linearGradient id="g"><stop offset="0"/><stop offset="1" style="stop-color:rgb(255,0,0)"/></linearGradient></defs><rect x="20" y="20" width="100" height="60" fill="navy"/><rect x="150" y="20" width="100" height="60" fill="url(#g)"/><path class="w" stroke-width="4" d="M20 120L280 120"/><rect x="20" y="140" width="50" height="40"/><text x="100" y="170" font-size="20">Load current</text></svg>';

await step('[inv1] a dark screenshot becomes a light one, and the original stays in the paper', async () => {
  const a = await scope();
  await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  const [im] = await invert();
  must(im.from === a && im.asset !== a, JSON.stringify(im));
  must(im.width === 1, 'the width changed');
  const [bg, wave] = await colours(im.asset, [0.5, 0.1], [0.5, 0.46]);
  must(near(bg, [255, 255, 255]) && near(wave, [0, 0, 255]), `${bg} ${wave}`);
  const [old] = await colours(a, [0.5, 0.1]);
  must(near(old, [0, 0, 0]), 'the original changed');
  must((await page.locator('.fig .pic img').evaluate((i) => i.naturalWidth)) === 400, 'the page shows nothing');
});
await step('[inv2] the same line in the menu has a check mark then, and brings the original back', async () => {
  const a = await scope();
  await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  await invert();
  await open();
  must((await item().textContent()).includes('✓'), 'no check mark');
  await page.keyboard.press('Escape');
  const [im] = await invert();
  must(im.asset === a && !('from' in im), JSON.stringify(im));
  await open();
  must(!(await item().textContent()).includes('✓'), 'still checked');
  await page.keyboard.press('Escape');
});
await step('[inv3] one Undo takes it back, one Redo brings it again', async () => {
  const a = await scope();
  await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  const [x] = await invert();
  await page.keyboard.press('Control+z');
  must((await images())[0].asset === a, 'not undone');
  await page.keyboard.press('Control+y');
  must((await images())[0].asset === x.asset, 'not redone');
});
await step('[inv4] a drawing stays a drawing, in the PDF and in Word', async () => {
  const a = await add('circuit.svg', SVG);
  must((await info(a)).mime === 'application/pdf', 'the test drawing is no PDF');
  await put([p('Alpha'), fig('fig:a', 'Circuit.', [a])]);
  const [im] = await invert(),
    i = await info(im.asset);
  must(i.mime === 'application/pdf', `it became ${i.mime}`);
  must(i.orig?.mime === 'image/svg+xml', 'no SVG for Word');
  const c = await colours(im.asset, [0.9, 0.9], [0.2, 0.3], [0.5, 0.6], [0.1, 0.8]);
  must(
    near(c[0], [0, 0, 0]) && near(c[1], [255, 255, 127]) && near(c[2], [0, 0, 255]) && near(c[3], [255, 255, 255]),
    c.join(' | '),
  );
  await build();
  const w = await word(),
    svgs = w.names.filter((n) => /media\/.*\.svg$/.test(n));
  must(svgs.length === 1, `drawings in Word: ${svgs}`);
  const all = await ev(async () => (await __app.toZip()).size);
  must(all > 0, 'no file');
});
await step('[inv5] saved and opened again, the picture is inverted and its original comes back', async () => {
  for (const [name, make] of [
    ['png', () => scope()],
    ['jpg', () => scope('image/jpeg', 'photo.jpg')],
    ['svg', () => add('circuit.svg', SVG)],
  ]) {
    const a = await make();
    await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
    const [was] = await invert();
    await reopen();
    const [im] = await images();
    must(im.asset === was.asset && im.from === a, `${name}: ${JSON.stringify(im)}`);
    must(!!(await info(a)), `${name}: the original is not in the file`);
    if (name === 'svg') must((await info(a)).orig?.text.includes('navy'), 'the SVG of the original is lost');
    const [back] = await invert();
    must(back.asset === a, `${name}: not back`);
    await build();
  }
});
await step('[inv6] of several pictures only the one under the mouse is inverted', async () => {
  const [a, b, c] = [await scope(), await scope('image/jpeg', 'photo.jpg'), await add('circuit.svg', SVG)];
  const im = [a, b, c].map((asset, i) => ({ asset, width: 0.48, sub: `Part ${i + 1}` }));
  await put([p('Alpha'), fig('fig:a', 'Waves.', im)]);
  const r = await invert(1);
  must(
    r[0].asset === a && r[1].from === b && r[2].asset === c && r[1].sub === 'Part 2' && r[1].width === 0.48,
    JSON.stringify(r),
  );
  must((await info(r[1].asset)).mime === 'image/jpeg', 'the photo is no JPEG now');
  await invert(2);
  await reopen();
  await build();
  const x = await images();
  must(x[1].from === b && x[2].from === c && x[2].sub === 'Part 3', JSON.stringify(x));
});
await step('[inv7] Word gets the inverted picture only', async () => {
  const a = await scope();
  await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  await invert();
  const w = await word();
  must(w.names.filter((n) => /word\/media\/./.test(n)).length === 1, w.names.filter((n) => /media/.test(n)).join());
});
await step('[inv8] draw.io colours, see-through parts, masks and photos inside a drawing come out right', async () => {
  const photo = await ev(() => {
    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 40;
    const g = c.getContext('2d');
    g.fillStyle = '#f00';
    g.fillRect(0, 0, 20, 40);
    return c.toDataURL();
  });
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="300px" height="200px" viewBox="0 0 300 200" style="background: transparent; background-color: transparent; color-scheme: light dark;"><defs><mask id="m"><rect width="300" height="200" fill="white"/><rect x="40" y="20" width="20" height="60"/></mask></defs><rect x="20" y="20" width="100" height="60" fill="#dae8fc" stroke="#6c8ebf" style="fill: light-dark(#dae8fc, var(--x, #1d293b)); stroke: light-dark(rgb(108, 142, 191), rgb(92, 121, 163));"/><g mask="url(#m)"><rect x="20" y="20" width="60" height="60" fill="green"/></g><rect x="150" y="20" width="100" height="60" fill="blue" opacity="0.5"/><image x="20" y="120" width="60" height="60" href="${photo}"/><circle cx="200" cy="150" r="20" stroke="currentColor"/></svg>`;
  const a = await add('flow.svg', s);
  await put([p('Alpha'), fig('fig:a', 'Flow.', [a])]);
  const at = [
      [0.35, 0.3],
      [0.17, 0.3],
      [0.1, 0.3],
      [0.6, 0.3],
      [0.1, 0.7],
      [0.23, 0.7],
      [0.66, 0.75],
      [0.95, 0.95],
    ],
    x = await colours(a, ...at),
    [im] = await invert(),
    y = await colours(im.asset, ...at);
  must(
    x.every((c, i) =>
      near(
        c.map((v) => 255 - v),
        y[i],
      ),
    ),
    `${x.join(' | ')} -> ${y.join(' | ')}`,
  );
  const [o, n] = [await info(a), await info(im.asset)];
  must(
    o.w === n.w && n.orig?.text.includes('light-dark') === false,
    `Word gets no drawing, or it is less sharp: ${o.w} ${n.w}`,
  );
});
await step('[inv9] a drawing with a filter, which cannot be turned round part by part, is still right', async () => {
  const a = await add(
    'odd.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200"><rect width="300" height="200" fill="#eee"/><rect x="20" y="20" width="100" height="60" fill="#c00" style="mix-blend-mode:multiply"/><rect x="60" y="40" width="100" height="60" fill="#0c0" style="mix-blend-mode:multiply"/></svg>',
  );
  await put([p('Alpha'), fig('fig:a', 'Odd.', [a])]);
  const at = [
      [0.1, 0.2],
      [0.35, 0.3],
      [0.5, 0.4],
      [0.9, 0.9],
    ],
    x = await colours(a, ...at),
    [im] = await invert(),
    y = await colours(im.asset, ...at);
  must(
    x.every((c, i) =>
      near(
        c.map((v) => 255 - v),
        y[i],
      ),
    ),
    `${x.join(' | ')} -> ${y.join(' | ')}`,
  );
});
await step('[inv10] while the author types above, the picture is still the right one', async () => {
  const a = await scope();
  await put([p('Alpha words'), fig('fig:a', 'Waves.', [a])]);
  await open();
  await ev(() => {
    const v = __app.view;
    setTimeout(() => v.dispatch(v.state.tr.insertText('New ', 1)), 0);
  });
  await item().click();
  await W(800);
  const [im] = await images();
  must(im.from === a, JSON.stringify(im));
});
await step('[inv12] with Track Changes on it can be rejected like any other change', async () => {
  const a = await scope();
  await put([p('Alpha words'), fig('fig:a', 'Waves.', [a])]);
  await page.keyboard.press('Control+Alt+t');
  try {
    const two = await invert();
    must(two.length === 2 && two[0].asset === a && two[1].from === a, JSON.stringify(two));
    const back = await invert(1);
    must(back.at(-1).asset === a && back.length < 3, `turned back: ${JSON.stringify(back)}`);
    const again = await invert(back.length - 1);
    must(again.at(-1).from === a && again.length < 3, `turned again: ${JSON.stringify(again)}`);
    await reopen(false);
    await build();
    must((await images()).at(-1).from === a, 'lost in the file');
  } finally {
    await page.keyboard.press('Control+Alt+t');
  }
});
await step('[inv11] the LaTeX names the original, and only then', async () => {
  const a = await scope();
  await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  must(!(await tex()).includes('inverted from'), 'a note without need');
  await invert();
  must((await tex()).includes(`% inverted from figures/${a}`), 'no note');
  await openAgain();
  must((await images()).length === 1, 'no figure');
});
await done();
