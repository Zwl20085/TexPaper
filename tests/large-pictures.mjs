// Very large pictures are made smaller when they are added, look the same, and a card says so. Run after `npm run build`.
import JSZip from 'jszip';
import { deflateSync, crc32 } from 'node:zlib';
import { start, step, done, put, p, W, ev, caret, tab, word, openAgain } from './regress-lib.mjs';
const { page } = await start();
const need = (ok, what) => {
  if (!ok) throw new Error(typeof what === 'string' ? what : JSON.stringify(what));
};
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** One curve of 200,000 points with noise and a single spike. */
const N = 200000,
  y = (i) => (i === 77777 ? 15 : 150 + 60 * Math.sin(i / 9000) + 6 * (rnd() - 0.5));
const wave = () =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="300" viewBox="0 0 800 300"><rect width="800" height="300" fill="#fff"/><path fill="none" stroke="#1f5fa8" stroke-width="1" d="M${Array.from({ length: N }, (_, i) => `${(20 + (760 * i) / N).toFixed(4)} ${y(i).toFixed(4)}`).join('L')}"/><text x="400" y="290" font-size="14" font-family="Arial">Time (ms)</text></svg>`,
  );
function png(w, h, dot) {
  const d = Buffer.alloc((w * 3 + 1) * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const c = dot(i, j),
        o = j * (w * 3 + 1) + 1 + i * 3;
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
    }
  const chunk = (t, b) => {
      const o = Buffer.alloc(b.length + 12);
      o.writeUInt32BE(b.length);
      o.write(t, 4);
      b.copy(o, 8);
      o.writeUInt32BE(crc32(o.subarray(4, b.length + 8)), b.length + 8);
      return o;
    },
    H = Buffer.alloc(13);
  H.writeUInt32BE(w);
  H.writeUInt32BE(h, 4);
  H[8] = 8;
  H[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', H),
    chunk('IDAT', deflateSync(d, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** The same kind of curve as Visio puts it into an EMF, 16000 units wide. */
function emf() {
  const R = [],
    r = (t, b) => {
      const h = Buffer.alloc(8);
      h.writeUInt32LE(t);
      h.writeUInt32LE(8 + b.length, 4);
      R.push(h, b);
    },
    ints = (...v) => {
      const b = Buffer.alloc(v.length * 4);
      v.forEach((x, i) => b.writeInt32LE(x, i * 4));
      return b;
    };
  r(17, ints(8));
  r(9, ints(16000, 6000));
  r(11, ints(16000, 6000));
  r(38, ints(1, 0, 12, 0, 0x1f5fa8));
  r(37, ints(1));
  const parts = 220,
    n = 5000;
  for (let k = 0; k < parts; k++) {
    const b = Buffer.alloc(20 + n * 4);
    b.writeInt32LE(16000, 8);
    b.writeInt32LE(6000, 12);
    b.writeUInt32LE(n, 16);
    for (let i = 0; i < n; i++) {
      const z = (k * (n - 1) + i) / (parts * n);
      b.writeInt16LE(Math.round(500 + 15000 * z), 20 + i * 4);
      b.writeInt16LE(Math.round(3000 + 1500 * Math.sin(z * 30) + 100 * rnd()), 22 + i * 4);
    }
    r(87, b);
  }
  r(14, ints(0, 16, 20));
  const body = Buffer.concat(R),
    H = Buffer.alloc(108);
  H.writeUInt32LE(1);
  H.writeUInt32LE(108, 4);
  [0, 0, 15999, 5999, 0, 0, 16000, 6000].forEach((v, i) => H.writeInt32LE(v, 8 + i * 4));
  H.write(' EMF', 40);
  H.writeUInt32LE(0x10000, 44);
  H.writeUInt32LE(108 + body.length, 48);
  H.writeUInt32LE(R.length / 2 + 1, 52);
  H.writeUInt16LE(2, 56);
  [16000, 6000, 160, 60].forEach((v, i) => H.writeInt32LE(v, 72 + i * 4));
  H.writeInt32LE(160000, 100);
  H.writeInt32LE(60000, 104);
  return Buffer.concat([H, body]);
}
async function add(name, buffer) {
  await put([p('Alpha words here.')]);
  await caret('Alpha words here.');
  await tab('Insert');
  await ev(() => {
    document.querySelector('.bignote')?.remove();
    document.querySelector('.toast')?.remove();
    window.before = new Set(__app.assets.map.keys());
    window.busy = false;
    new MutationObserver(() => {
      if (document.querySelector('.bignote [aria-busy]')) window.busy = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const c = page.waitForEvent('filechooser');
  await page.click('.pane:not([hidden]) button[aria-label="Figure"]');
  await (await c).setFiles({ name, mimeType: '', buffer });
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-busy=true]') &&
      ([...__app.assets.map.keys()].some((k) => !before.has(k)) || document.querySelector('.toast')),
    null,
    { timeout: 35000 },
  );
  await W(200);
  return ev(() => {
    const a = [...__app.assets.map.values()].find((x) => !before.has(x.name));
    return {
      busy,
      note: document.querySelector('.bignote')?.innerText ?? '',
      toast: document.querySelector('.toast')?.innerText ?? '',
      ...(a
        ? {
            name: a.name,
            mime: a.mime,
            size: a.data.length,
            w: a.w,
            h: a.h,
            orig: a.orig && { mime: a.orig.mime, size: a.orig.data.length },
          }
        : {}),
    };
  });
}
await step(
  '[large1] a drawing with 200,000 points stays a drawing, small, with its spike, and Word gets the drawing too',
  async () => {
    const src = wave(),
      r = await add('scope.svg', src);
    need(src.length > 3e6, 'the test drawing is too small');
    need(r.mime === 'application/pdf' && r.size < 1e6 && r.orig?.mime === 'image/svg+xml' && r.orig.size < 1e6, r);
    need(r.busy && /vector drawing/.test(r.note) && /→/.test(r.note), r);
    const top = await ev(async (n) => {
      const i = await createImageBitmap(await (await fetch(__app.assets.url(n))).blob()),
        c = new OffscreenCanvas(i.width, i.height),
        g = c.getContext('2d');
      g.drawImage(i, 0, 0);
      const d = g.getImageData(0, 0, i.width, i.height).data;
      for (let k = 0; k < d.length; k += 4) if (d[k] < 200) return Math.floor(k / 4 / i.width) / i.height;
    }, r.name);
    need(top > 0.04 && top < 0.06, `the spike ends at ${top}`);
    const d = await word();
    need(
      d.names.some((f) => /media\/.*\.svg$/.test(f)),
      d.names.filter((f) => /media/.test(f)),
    );
    await openAgain();
    const again = await ev((n) => {
      const a = __app.assets.get(n);
      return a && { mime: a.mime, size: a.data.length };
    }, r.name);
    need(again?.mime === 'application/pdf' && again.size === r.size, { r, again });
  },
);
await step('[large2] a large photo becomes a JPEG of 4300 pixels', async () => {
  const r = await add(
    'sem.png',
    png(4800, 1600, (i, j) => {
      const v = 120 + 60 * Math.sin(i / 90) * Math.cos(j / 70);
      return [v + 4 * rnd(), v * 0.9 + 4 * rnd(), v * 0.8 + 4 * rnd()];
    }),
  );
  need(r.mime === 'image/jpeg' && r.w === 4300 && /600 dpi/.test(r.note) && r.size < 4e6, r);
});
await step('[large3] a large picture of flat colours stays exact', async () => {
  const src = png(4000, 2600, (i, j) =>
      (((i >> 3) * 7919) ^ ((j >> 3) * 104729)) % 3 ? [255, 255, 255] : [200, 0, 0],
    ),
    raw = Buffer.concat([src, Buffer.alloc(9e6)]),
    r = await add('flat.png', raw);
  need(r.mime === 'image/png' && r.w === 4000 && r.size < 3e6, r);
});
await step('[large4] a large EMF keeps its shape and all its strokes, and becomes a small drawing', async () => {
  const r = await add('visio.emf', emf());
  need(r.mime === 'application/pdf' && r.size < 1.5e6 && Math.abs(r.w / r.h - 16 / 6) < 0.02 && r.busy, r);
});
await step('[large5] a Visio file itself: the author reads what to do', async () => {
  const z = new JSZip();
  z.file('visio/document.xml', '<x/>');
  const r = await add('plan.vsdx', await z.generateAsync({ type: 'nodebuffer' }));
  need(!r.name && /Save As/.test(r.toast) && /SVG/.test(r.toast), r);
});
await step('[large6] small pictures come in as before, without a card', async () => {
  const r = await add(
    'small.svg',
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="200" height="90" fill="#36c"/></svg>',
    ),
  );
  need(r.name && !r.note && !r.busy, r);
});
await step('[large7] a fine mesh goes to Word as a picture, since Word would draw its thin lines black', async () => {
  let s = '';
  for (let i = 0; i < 130; i++)
    for (let j = 0; j < 130; j++) {
      const [x, y] = [20 + i * 2.9, 20 + j * 2.9];
      const fill = `#${(((i + j) >> 3) * 7 + 16).toString(16)}80c0`;
      for (const d of [`M${x} ${y}h2.9l-2.9 2.9z`, `M${x + 2.9} ${y}v2.9h-2.9z`])
        s += `<path d="${d}" style="fill:${fill};stroke:#000000;stroke-width:0.03;stroke-linejoin:round"/>\n`;
    }
  const src = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420" viewBox="0 0 420 420">${s}</svg>`;
  const r = await add('mesh.svg', Buffer.from(src));
  need(src.length > 2e6 && r.mime === 'image/png' && r.w === 4300 && !r.orig && /sharp picture/.test(r.note), r);
  await openAgain();
  const d = await word();
  need(!d.names.some((f) => /media\/.*\.svg$/.test(f)), d.names);
});
await done();
