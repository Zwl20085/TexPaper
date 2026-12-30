/** The colours of a picture turned round, as in a photographic negative: a dark oscilloscope screen becomes a white one. The result is a picture of its own; the one it was made from is never touched. */
import type { Asset } from './assets';
import { canvasOf, cleanSvg, decode, encode, metafileSvg, rasterPdf } from './pictures';

/** A new picture file, ready to be added to the paper like any other. A drawing stays a drawing where the result is proven right. */
export async function invertPicture(a: Asset, add: (f: File) => Promise<Asset>): Promise<Asset> {
  const stem = a.name.replace(/\.\w+$/, '').replace(/-[a-z0-9]{4}(-\d+)?$/, ''),
    file = (d: Uint8Array | string, ext: string, type: string) =>
      new File([d as BlobPart], `${stem}-inverted.${ext}`, { type });
  const svg = a.orig && !a.big ? await invertDrawing(a.orig).catch(() => null) : null;
  if (svg && a.mime === 'application/pdf')
    try {
      const b = await add(file(svg, 'svg', 'image/svg+xml'));
      if (b.mime === a.mime && (await negatives(a.data, b.data))) return b;
    } catch {
      /* The picture of it does as well. */
    }
  const c =
    a.mime === 'application/pdf'
      ? (await rasterPdf(a.data.slice(), 4300)).c
      : await draw(new Blob([a.data as BlobPart], { type: a.mime }));
  negate(c);
  const b = await add(
    a.mime === 'image/jpeg'
      ? file(await encode(c, 'image/jpeg', 0.95), 'jpg', 'image/jpeg')
      : file(await encode(c), 'png', 'image/png'),
  );
  // The paper holds a picture of this drawing, as sharp as before. Word shows the drawing.
  if (svg) b.orig = { name: `${stem}-inverted.svg`, mime: 'image/svg+xml', data: new TextEncoder().encode(svg) };
  return b;
}
async function draw(b: Blob, width = 0): Promise<HTMLCanvasElement> {
  const u = URL.createObjectURL(b);
  try {
    const i = await decode(u),
      k = width ? width / i.naturalWidth : 1,
      [c, g] = canvasOf(i.naturalWidth * k, i.naturalHeight * k);
    g.drawImage(i, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(u);
  }
}
function negate(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  g.save();
  g.globalCompositeOperation = 'difference';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.restore();
}

// ---------- drawings ----------
let pen: CanvasRenderingContext2D | null = null;
/** The opposite of one colour of an SVG. Words such as `none` and links to gradients stay. Null for a colour that is not understood. */
export function opposite(v: string): string | null {
  const s = v
    .trim()
    .replace(/^light-dark\(\s*((?:[^(),]|\([^()]*\))*),[\s\S]*\)$/, '$1')
    .trim();
  if (/^(none|inherit|initial|unset|currentcolor|context-(fill|stroke)|transparent|url\(.*)$/i.test(s)) return s;
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.fillStyle = '#010203';
  pen.fillStyle = s;
  const a = String(pen.fillStyle);
  pen.fillStyle = '#040506';
  pen.fillStyle = s;
  if (pen.fillStyle !== a) return null;
  const x = /^#(..)(..)(..)$/.exec(a);
  if (x)
    return `#${x
      .slice(1)
      .map((h) => (255 - parseInt(h, 16)).toString(16).padStart(2, '0'))
      .join('')}`;
  const r = /^rgba\((\d+), (\d+), (\d+), ([\d.e-]+)\)$/.exec(a);
  return r && `rgba(${255 - +r[1]}, ${255 - +r[2]}, ${255 - +r[3]}, ${r[4]})`;
}
const PAINT = ['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color'],
  RULE =
    /(^|[;{\s])(fill|stroke|color|stop-color|flood-color|lighting-color|background|background-color)(\s*:\s*)((?:[^;}!()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+)/gi;
/** The drawing with every colour turned round, or null when that does not give the negative of what it looked like. */
async function invertDrawing(o: NonNullable<Asset['orig']>): Promise<string | null> {
  const src =
    o.mime === 'image/svg+xml'
      ? new TextDecoder().decode(o.data)
      : /x-emf|x-wmf/.test(o.mime)
        ? await metafileSvg(o.data)
        : null;
  if (!src) return null;
  const { el, html } = cleanSvg(src);
  if (html !== null) return null;
  const write = () => new XMLSerializer().serializeToString(el),
    before = write(),
    all = [el, ...el.querySelectorAll('*')];
  let clear = true;
  const turn = (v: string) => {
      const n = opposite(v);
      if (n === null) clear = false;
      return n ?? v;
    },
    rules = (t: string) => t.replace(RULE, (_m, a, k, c, v) => `${a}${k}${c}${turn(v)}`);
  for (const e of all) {
    // A mask is about light and dark, not about colour.
    if (e.closest('mask')) {
      if (e.localName === 'mask') for (const k of ['fill', 'color']) if (!e.hasAttribute(k)) e.setAttribute(k, '#000');
      continue;
    }
    for (const k of PAINT) {
      const v = e.getAttribute(k);
      if (v) e.setAttribute(k, turn(v));
    }
    const st = e.getAttribute('style');
    if (st) e.setAttribute('style', rules(st));
    if (e.localName === 'style') e.textContent = rules(e.textContent ?? '');
    if (e.localName === 'stop' && !e.hasAttribute('stop-color')) e.setAttribute('stop-color', '#fff');
    if (e.localName === 'image') {
      const X = 'http://www.w3.org/1999/xlink',
        h = e.getAttribute('href') ?? e.getAttributeNS(X, 'href') ?? '';
      if (!h.startsWith('data:')) return null;
      e.removeAttributeNS(X, 'href');
      e.setAttribute('href', await negativePhoto(h));
    }
  }
  if (!clear) return null;
  // What names no colour is black, and so is white now; the paper behind the drawing becomes black.
  for (const k of ['fill', 'color']) if (!el.hasAttribute(k)) el.setAttribute(k, '#fff');
  const [x, y, w, h] = el
      .getAttribute('viewBox')!
      .trim()
      .split(/[\s,]+/),
    back = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
  for (const [k, v] of Object.entries({ x, y, width: w, height: h, fill: '#000', stroke: 'none' }))
    back.setAttribute(k, v);
  el.prepend(back);
  const after = write(),
    pic = (s: string) => draw(new Blob([s], { type: 'image/svg+xml' }), W);
  const was = await pic(before);
  negate(was);
  return alike(was, await pic(after)) ? after : null;
}
/** A photo inside a drawing. Its see-through parts stay see-through. */
async function negativePhoto(url: string): Promise<string> {
  const i = await decode(url),
    c = document.createElement('canvas');
  c.width = i.naturalWidth;
  c.height = i.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(i, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height),
    p = d.data;
  for (let k = 0; k < p.length; k += 4) {
    p[k] = 255 - p[k];
    p[k + 1] = 255 - p[k + 1];
    p[k + 2] = 255 - p[k + 2];
  }
  g.putImageData(d, 0, 0);
  return /^data:image\/jpe?g/i.test(url) ? c.toDataURL('image/jpeg', 0.95) : c.toDataURL();
}

// ---------- the proof ----------
const W = 1400;
const negatives = async (a: Uint8Array, b: Uint8Array) => {
  const [x, y] = [(await rasterPdf(a.slice(), W)).c, (await rasterPdf(b.slice(), W)).c];
  negate(x);
  return alike(x, y);
};
/** The same picture. The soft edges of letters may differ a little, since light letters on dark are drawn thinner; a mark that is gone or has the wrong colour may not. */
function alike(a: HTMLCanvasElement, b: HTMLCanvasElement): boolean {
  if (Math.abs(a.height - b.height) > 1) return false;
  const h = Math.min(a.height, b.height),
    w = Math.min(a.width, b.width),
    px = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, w, h).data,
    p = px(a),
    q = px(b),
    B = 10,
    cells = new Float64Array(Math.ceil(w / B) * Math.ceil(h / B));
  let far = 0;
  for (let i = 0; i < p.length; i += 4) {
    const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])),
      n = i / 4;
    if (d > 110) far++;
    cells[Math.floor(Math.floor(n / w) / B) * Math.ceil(w / B) + Math.floor((n % w) / B)] += d;
  }
  const worst = cells.reduce((m, x) => Math.max(m, x), 0) / (B * B);
  if (location.search.includes('debug')) console.log('negative check', far, worst);
  return far <= 3 && worst < 30;
}
