// Pictures that take long to come in: the author goes on working meanwhile. Run after `npm run build`.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import {
  start,
  step,
  done,
  put,
  p,
  W,
  ev,
  caret,
  body,
  type,
  tab,
  toast,
  fig,
  picture,
  json,
  openAgain,
  word,
} from './regress-lib.mjs';
const { page } = await start();
/** A file takes 1.2 s to read, as a large drawing does. */
await ev(() => {
  const f = Blob.prototype.arrayBuffer;
  window.slow = 1200;
  Blob.prototype.arrayBuffer = async function () {
    if (this instanceof File && window.slow) await new Promise((k) => setTimeout(k, window.slow));
    return f.call(this);
  };
});
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="200" height="90" fill="#36c"/><text x="20" y="150" font-size="16">Load</text></svg>';
const pick = async (button = 'Figure') => {
  const c = page.waitForEvent('filechooser');
  await page.click(`.pane:not([hidden]) button[aria-label="${button}"]`);
  await (await c).setFiles({ name: 'measured.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
};
const three = () => put([p('Alpha words here.'), p('Beta words here.'), p('Gamma words')]),
  figures = () =>
    ev(() => {
      const o = [];
      __app.view.state.doc.descendants((n) => {
        if (n.type.name === 'figure') o.push(n.attrs.images.length);
      });
      return o;
    });
const come = async (n = 1) => {
  for (let i = 0; i < 80 && (await figures()).length < n; i++) await W(50);
  await W(200);
};

await step(
  '[a132] a figure that is still coming in goes to its own place, not into the words being typed',
  async () => {
    await three();
    await caret('Alpha words here.');
    await tab('Insert');
    await pick();
    await W(200);
    await caret('Gamma words');
    await type(' that are still being typed while it loads', 60);
    await come();
    await W(300);
    const b = await body(),
      want = [
        'paragraph: Alpha words here.',
        'figure: ',
        'paragraph: Beta words here.',
        'paragraph: Gamma words that are still being typed while it loads',
      ];
    if (b.join('|') !== want.join('|')) throw new Error(b.join(' | '));
  },
);
await step('[a133] a figure that is still coming in never lands in the paper opened meanwhile', async () => {
  await three();
  await caret('Alpha words here.');
  await tab('Insert');
  await pick();
  await W(200);
  await put([p('Another paper.')]);
  await W(2500);
  const b = await body();
  if (b.join('|') !== 'paragraph: Another paper.') throw new Error(b.join(' | '));
});
await step('[a134] a picture added to a figure arrives there while the author types above it', async () => {
  const a = await ev(() => {
    window.slow = 0;
  }).then(() => picture());
  await ev(() => {
    window.slow = 1200;
  });
  await put([p('Alpha words'), fig('fig:a', 'Measured waves.', [a]), p('Beta words here.')]);
  await caret('Measured waves.');
  await W(200);
  await tab('Figure');
  await pick('Add picture');
  await W(200);
  await caret('Alpha words');
  await type(' and more', 60);
  await W(2000);
  const n = await figures(),
    b = await body();
  if (n[0] !== 2 || b[0] !== 'paragraph: Alpha words and more')
    throw new Error(`${n} pictures; ${b.join(' | ')}; ${await toast()}`);
});
await step('[a135] a picture that takes long to come in shows that it is on its way', async () => {
  await three();
  await caret('Alpha words here.');
  await tab('Insert');
  const seen = () =>
    ev(
      () =>
        document.body.innerText +
        [...document.querySelectorAll('[role=progressbar],progress,[aria-busy=true]')].map(() => '#').join(''),
    );
  const was = await seen();
  await pick();
  await W(900);
  const now = await seen();
  await come();
  const less = (s) =>
    s.replace(/Building…|Updating…|[\d.]+ ?s\b|built in|Saved[^\n]*|Saving[^\n]*/g, '').replace(/\s+/g, ' ');
  if (
    !/measured\.svg|picture|figure is|reading|adding|#/i.test(less(now).replace(less(was), '')) ||
    less(now) === less(was)
  )
    throw new Error('nothing on the screen says so');
});
/** Seconds that the import takes, next to what the browser needs to draw the same file. */
const cost = (make, arg) =>
  ev(
    async ([make, arg]) => {
      window.slow = 0;
      const t = await (0, eval)(`(${make})`)(arg),
        f = new File([t], 'large.svg', { type: 'image/svg+xml' });
      const a = performance.now();
      const i = new Image();
      i.src = URL.createObjectURL(f);
      await i.decode();
      const c = document.createElement('canvas');
      c.width = 2400;
      c.height = 1500;
      c.getContext('2d').drawImage(i, 0, 0, 2400, 1500);
      await new Promise((k) => c.toBlob(k));
      const b = performance.now();
      await __app.assets.add(f, 'large.svg');
      return [b - a, performance.now() - b];
    },
    [String(make), arg],
  );
await step('[a136] a drawing with 8000 labels comes in about as fast as the browser draws it', async () => {
  const [own, ours] = await cost((n) => {
    let s = '';
    for (let i = 0; i < n; i++)
      s += `<text x="${(i * 7919) % 700}" y="${(i * 104729) % 480}" font-size="3">R${i} 4.7 k</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">${s}</svg>`;
  }, 8000);
  if (ours > own * 4 + 1000) throw new Error(`${Math.round(ours)} ms, the browser needs ${Math.round(own)}`);
});
await step('[a137] a drawing with a PNG photo in it comes in about as fast as the browser draws it', async () => {
  const [own, ours] = await cost(() => {
    const c = document.createElement('canvas');
    c.width = 2600;
    c.height = 1700;
    const g = c.getContext('2d'),
      r = g.createLinearGradient(0, 0, 2600, 1700);
    r.addColorStop(0, '#246');
    r.addColorStop(0.5, '#db8');
    r.addColorStop(1, '#642');
    g.fillStyle = r;
    g.fillRect(0, 0, 2600, 1700);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><image width="600" height="400" href="${c.toDataURL('image/png')}"/></svg>`;
  });
  if (ours > own * 4 + 1500) throw new Error(`${Math.round(ours)} ms, the browser needs ${Math.round(own)}`);
});
await step('[a138] words are kept in the browser when a picture is too large for its store', async () => {
  await ev(() => {
    window.slow = 0;
  });
  await put([p('Alpha words')]);
  const a = await picture();
  // Chrome takes at most 133 MB in one record; a waveform of 100 MB makes 44 MB of PDF beside it.
  await ev((a) => {
    const x = __app.assets.get(a),
      v = __app.view,
      s = v.state.schema.nodes;
    __app.assets.put({
      ...x,
      name: 'wave.png',
      orig: { name: 'wave.svg', mime: 'image/svg+xml', data: new Uint8Array(1.4e8) },
    });
    let e = 0;
    v.state.doc.forEach((n, q) => {
      if (n.type.name === 'bibliography') e = q;
    });
    v.dispatch(
      v.state.tr.insert(
        e,
        s.figure.create({ id: 'fig:w', images: [{ asset: 'wave.png', width: 1, sub: '' }] }, s.caption.create()),
      ),
    );
  }, a);
  await caret('Alpha words');
  await type(' that must not get lost', 10);
  await W(4000);
  const said = await ev(() => document.querySelector('.saved').textContent);
  // As after a crash: the store alone counts, not the words that a closing page still writes down.
  const kept = await ev(async () => {
    const d = await new Promise((k) => {
      const r = indexedDB.open('ieee-paper-editor');
      r.onsuccess = () => k(r.result);
    });
    const all = await new Promise((k) => {
      const r = d.transaction('papers').objectStore('papers').getAll();
      r.onsuccess = () => k(r.result);
    });
    d.close();
    return all.some((x) => JSON.stringify(x.doc).includes('must not get lost'));
  });
  if (!kept) throw new Error(`the words are not in the store; the page says “${said}”; ${await toast()}`);
});
/** A plot as Matplotlib writes it. */
const scatter = (n) =>
  ev(async (n) => {
    window.slow = 0;
    let x = 7,
      s = '';
    const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++)
      s += `<use href="#m" x="${(r() * 680).toFixed(6)}" y="${(r() * 390).toFixed(6)}" style="fill: #1f77b4; stroke: #1f77b4; stroke-width: 1"/>`;
    const a = __app.assets.get(
      await __app.assets.add(
        new File(
          [
            `<svg xmlns="http://www.w3.org/2000/svg" width="687" height="400" viewBox="0 0 687 400"><defs><path id="m" d="M-1 0A1 1 0 1 0 1 0A1 1 0 1 0 -1 0z"/></defs>${s}</svg>`,
          ],
          'scatter.svg',
        ),
        'scatter.svg',
      ),
    );
    return [a.mime, a.w];
  }, n);
await step('[a139] a plot with 3500 markers stays a drawing, which takes about a second', async () => {
  const [mime] = await scatter(3500);
  if (mime !== 'application/pdf') throw new Error(`it became ${mime}`);
});
await step('[a140] a drawing that becomes a picture has 600 dots per inch over both columns', async () => {
  const [mime, w] = await scatter(30000);
  if (mime === 'image/png' && w < 4290) throw new Error(`${w} pixels, ${Math.round(w / 7.16)} dots per inch`);
});
/** A paper with two figures from files of the same name, as two drawings from different folders have. Gives the colour of each drawing that is kept beside its picture. */
const twoDrawings = async () => {
  await ev(() => {
    window.slow = 0;
  });
  const names = [];
  for (const c of ['#aa1111', '#11aa11'])
    names.push(
      await ev(
        (c) =>
          __app.assets.add(
            new File(
              [
                `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="200" height="90" fill="${c}"/></svg>`,
              ],
              'circuit.svg',
            ),
            'circuit.svg',
          ),
        c,
      ),
    );
  await ev((names) => {
    const v = __app.view,
      S = v.state.schema.nodes;
    let e = 0;
    v.state.doc.forEach((n, q) => {
      if (n.type.name === 'bibliography') e = q;
    });
    v.dispatch(
      v.state.tr.insert(
        e,
        names.map((asset, i) =>
          S.figure.create({ id: `fig:${i}`, images: [{ asset, width: 1, sub: '' }] }, S.caption.create()),
        ),
      ),
    );
  }, names);
};
const drawings = () =>
  ev(() => {
    const o = [];
    __app.view.state.doc.descendants((n) => {
      if (n.type.name === 'figure') {
        const a = __app.assets.get(n.attrs.images[0].asset);
        o.push(/#\w{6}/.exec(new TextDecoder().decode(a?.orig?.data ?? new Uint8Array(0)))?.[0] ?? 'none');
      }
    });
    return o.join(' ');
  });
await step('[a141] the drawings stay in a paper that was saved and opened, so Word still gets them', async () => {
  await put([p('Alpha')]);
  await twoDrawings();
  await openAgain();
  const d = await drawings();
  if (/none/.test(d)) throw new Error(`drawings: ${d}`);
  if (!(await word()).names.some((n) => /media\/.*\.svg$/.test(n))) throw new Error('the Word file has no drawing');
});
await step('[a142] two drawings with the same file name are both in the saved file', async () => {
  await put([p('Alpha')]);
  await twoDrawings();
  const n = await ev(async () => {
    const t = new TextDecoder('latin1').decode(await (await __app.toZip()).arrayBuffer());
    return new Set(t.match(/figures\/originals\/[\w.-]+?\.svg/g)).size;
  });
  if (n !== 2) throw new Error(`${n} drawing for two figures`);
});
await step('[UU2] files saved before keep their drawing, and it never goes to another figure', async () => {
  const again = async (change) => {
    const z = await JSZip.loadAsync(
        Buffer.from(
          await ev(async () => {
            const d = new Uint8Array(await (await __app.toZip()).arrayBuffer());
            let s = '';
            for (const b of d) s += String.fromCharCode(b);
            return btoa(s);
          }),
          'base64',
        ),
      ),
      names = Object.keys(z.files).filter((n) => /originals\/./.test(n)),
      kept = await z.file(names[0]).async('uint8array');
    for (const n of names) z.remove(n);
    await change(z, kept);
    await ev(
      async (b) => {
        await __app.open(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'old.texpaper'));
      },
      await z.generateAsync({ type: 'base64' }),
    );
    await W(100);
    return drawings();
  };
  const one = async (name) => {
    await ev(() => {
      window.slow = 0;
    });
    const a = await ev(
      (name) =>
        __app.assets.add(
          new File(
            [
              '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="200" height="90" fill="#aa1111"/></svg>',
            ],
            name,
          ),
          name,
        ),
      name,
    );
    await put([p('Alpha'), fig('fig:a', 'Waves.', [a])]);
  };
  await one('my circuit (1).svg');
  let d = await again((z, k) => z.file('figures/originals/my circuit (1).svg', k));
  if (d !== '#aa1111') throw new Error(`one figure: ${d}`);
  await put([p('Alpha')]);
  await twoDrawings();
  d = await again((z, k) => z.file('figures/originals/circuit.svg', k));
  if (d !== 'none none') throw new Error(`two figures: ${d}`);
});
await step('[UU3] a PDF figure becomes the same picture every time, so the Word file is the same too', async () => {
  const b = readFileSync(new URL('./cases/waveforms.pdf', import.meta.url)).toString('base64'),
    seen = await ev(async (b) => {
      window.slow = 0;
      const seen = new Set();
      for (let i = 0; i < 16; i++) {
        if (i % 2)
          setTimeout(() => {
            const e = performance.now() + 40;
            while (performance.now() < e);
          }, i % 7);
        const a = __app.assets.get(
          await __app.assets.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'w.pdf'), 'w.pdf'),
        );
        seen.add([...new Uint8Array(await crypto.subtle.digest('SHA-1', a.preview))].join());
      }
      return seen.size;
    }, b);
  if (seen !== 1) throw new Error(`${seen} different pictures`);
});
await done();
