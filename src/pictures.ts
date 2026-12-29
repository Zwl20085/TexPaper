import type { Asset } from './assets';

/** What a picture file really is; clipboards and Windows often give no type, or a wrong one. */
export function sniff(d: Uint8Array, name = '', mime = ''): string {
  const at = (i: number, s: string) => [...s].every((c, k) => d[i + k] === c.charCodeAt(0));
  if (d[0] === 0x89 && at(1, 'PNG')) return 'image/png'; if (d[0] === 0xff && d[1] === 0xd8) return 'image/jpeg'; if (at(0, '%PDF')) return 'application/pdf'; if (at(0, 'GIF8')) return 'image/gif'; if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp'; if (at(0, 'BM')) return 'image/bmp';
  if (at(0, 'II*\0') || at(0, 'MM\0*')) return 'image/tiff'; if (at(40, ' EMF') && d[0] === 1) return 'image/x-emf'; if ((d[0] === 0xd7 && d[1] === 0xcd && d[2] === 0xc6 && d[3] === 0x9a) || ((d[0] === 1 || d[0] === 2) && !d[1] && d[2] === 9 && !d[3])) return 'image/x-wmf'; if (d[0] === 0x1f && d[1] === 0x8b) return 'application/gzip';
  const head = new TextDecoder().decode(d.subarray(0, 4000)); if (/<svg[\s>:]/i.test(head) || (/\.svg$/i.test(name) && /^\s*<[?!]/.test(head))) return 'image/svg+xml';
  return /^image\//.test(mime) ? mime : '';
}
const big = (n: number) => Math.max(1, Math.round(n));
export function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] { const c = document.createElement('canvas'); c.width = big(w); c.height = big(h); const g = c.getContext('2d', { alpha: false, willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; return [c, g]; }
export const encode = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Uint8Array>((ok, no) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a))) : no(new Error('The picture could not be converted.'))), type, q));
export async function decode(src: string): Promise<HTMLImageElement> { const img = new Image(); img.src = src; try { await img.decode(); } catch { throw new Error('This picture could not be read.'); } return img; }
async function gunzip(d: Uint8Array): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
/** EXIF orientation and colour components of a JPEG. */
function jpegInfo(d: Uint8Array) {
  let turn = 1, comps = 3; const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  for (let i = 2; i + 9 < d.length && d[i] === 0xff;) {
    const m = d[i + 1], len = v.getUint16(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { comps = d[i + 9]; break; }
    if (m === 0xe1 && d[i + 4] === 0x45 && d[i + 5] === 0x78) { const t = i + 10, le = d[t] === 0x49; const n = v.getUint32(t + 4, le) + t; try { for (let k = 0, c = v.getUint16(n, le); k < c; k++) if (v.getUint16(n + 2 + k * 12, le) === 0x112) turn = v.getUint16(n + 10 + k * 12, le); } catch { /* damaged tag */ } }
    i += 2 + len;
  }
  return { turn, comps };
}

type Picture = Omit<Asset, 'name'> & { ext: string };
/** Any picture people paste or drop → something pdfTeX, Word and the screen all show alike. */
export async function convertPicture(data: Uint8Array, fileName: string, hint = ''): Promise<Picture> {
  let mime = sniff(data, fileName, hint); if (mime === 'application/gzip') { data = await gunzip(data); mime = sniff(data, fileName.replace(/z$/i, '')); }
  const stem = fileName.replace(/\.\w+$/, '');
  switch (mime) {
    case 'application/pdf': { const r = await rasterPdf(data.slice(), 2100); return { ext: '.pdf', mime, data, w: r.c.width, h: r.c.height, preview: await encode(r.c) }; }
    case 'image/svg+xml': return fromSvg(new TextDecoder().decode(data), { name: `${stem}.svg`, mime });
    case 'image/x-emf': case 'image/x-wmf': {
      const { convertMetafileToSvg } = await import('emf-converter'); const buf = data.slice().buffer; let svg = await convertMetafileToSvg(buf, { viewport: 'frame' }).catch(() => null); svg ??= await convertMetafileToSvg(buf).catch(() => null);
      if (!svg) throw new Error(`“${fileName}” uses drawing commands that could not be read. In PowerPoint or Visio, save it as SVG or PDF and add that.`);
      return fromSvg(svg, { name: `${stem}${mime === 'image/x-emf' ? '.emf' : '.wmf'}`, mime, data });
    }
    case 'image/tiff': {
      const U = await import('utif2'); const buf = data.slice().buffer; const ifds = U.decode(buf); if (!ifds.length) throw new Error('This TIFF could not be read.'); const f = ifds.reduce((a, b) => ((b.t256 as number[])?.[0] > (a.t256 as number[])?.[0] ? b : a)); U.decodeImage(buf, f); const px = U.toRGBA8(f); const t = document.createElement('canvas'); t.width = f.width; t.height = f.height; t.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), f.width, f.height), 0, 0); const [c, g] = canvasOf(f.width, f.height); g.drawImage(t, 0, 0); return { ext: '.png', mime: 'image/png', data: await encode(c), w: c.width, h: c.height };
    }
    case 'image/png': case 'image/jpeg': case 'image/gif': case 'image/webp': case 'image/bmp': case 'image/avif': {
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime })); const img = await decode(url).finally(() => setTimeout(() => URL.revokeObjectURL(url), 5000)); const w = img.naturalWidth, h = img.naturalHeight;
      const j = mime === 'image/jpeg' ? jpegInfo(data) : null; const alpha = mime === 'image/png' && (data[25] === 4 || data[25] === 6 || findChunk(data, 'tRNS'));
      if (j ? j.turn === 1 && j.comps !== 4 : mime === 'image/png' && data[24] !== 16 && !alpha && data[28] === 0) return { ext: j ? '.jpg' : '.png', mime, data, w, h };
      // Turned phone photos, CMYK, transparency and other formats: redrawn once, upright on white.
      const [c, g] = canvasOf(w, h); g.drawImage(img, 0, 0); return j ? { ext: '.jpg', mime, data: await encode(c, 'image/jpeg', 0.95), w, h } : { ext: '.png', mime: 'image/png', data: await encode(c), w, h };
    }
  }
  throw new Error(`“${fileName}” is not a picture this app can read. Use PNG, JPG, TIFF, SVG, EMF, WMF or PDF.`);
}
const findChunk = (d: Uint8Array, name: string) => { for (let i = 8; i + 8 < d.length;) { const n = String.fromCharCode(...d.subarray(i + 4, i + 8)); if (n === name) return true; if (n === 'IDAT') return false; i += 12 + new DataView(d.buffer, d.byteOffset + i, 4).getUint32(0); } return false; };

const dataUrl = (svg: string) => { let s = ''; const u = new TextEncoder().encode(svg); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return `data:image/svg+xml;base64,${btoa(s)}`; };
const NSVG = 'http://www.w3.org/2000/svg';
/** Gives the drawing a real size, and turns HTML labels (draw.io) into SVG text. */
function cleanSvg(src: string): { el: SVGSVGElement; w: number; h: number; /** The drawing with its HTML labels untouched. */ html: string | null } {
  src = src.replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>/i, (m) => { const e = [...m.matchAll(/<!ENTITY\s+(\w+)\s+"([^"]*)"/g)]; ents = Object.fromEntries(e.map((x) => [x[1], x[2]])); return ''; }).replace(/&(\w+);/g, (m, n) => ents[n] ?? ({ nbsp: '\u00a0' } as Record<string, string>)[n] ?? m);
  let d = new DOMParser().parseFromString(src, 'image/svg+xml'); if (d.querySelector('parsererror')) { const h = new DOMParser().parseFromString(src, 'text/html').querySelector('svg'); if (!h) throw new Error('This SVG could not be read.'); d = new DOMParser().parseFromString(new XMLSerializer().serializeToString(h), 'image/svg+xml'); }
  const el = d.documentElement as unknown as SVGSVGElement; for (const x of el.querySelectorAll('script,metadata')) x.remove();
  const html = !!el.querySelector('foreignObject'), raw = html ? el.cloneNode(true) as Element : null;
  for (const f of [...el.querySelectorAll('foreignObject')]) {
    const sw = f.parentElement; if (sw?.localName === 'switch' && [...sw.children].some((c) => c !== f && ['text', 'g', 'image'].includes(c.localName))) { f.remove(); continue; }
    const box = f.querySelector('div,p,span') as HTMLElement | null; const st = box?.getAttribute('style') ?? ''; const n = (k: string) => Number(f.getAttribute(k)) || 0; const px = Math.max(...[...f.innerHTML.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])), 0) || 12;
    const lines = (f.innerHTML.replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).split('\n').map((x) => x.trim()).filter(Boolean); const t = d.createElementNS(NSVG, 'text');
    t.setAttribute('font-size', String(px)); t.setAttribute('font-family', /font-family:\s*([^;"]+)/.exec(f.innerHTML)?.[1] ?? 'Arial'); const mid = /center/.test(st + f.innerHTML); if (mid) t.setAttribute('text-anchor', 'middle');
    // draw.io places its labels with padding and margins inside a full-size box.
    const css = (k: string) => { const m = new RegExp(`(?:^|;)\\s*${k}:\\s*([\\d.-]+)px`).exec(st); return m ? Number(m[1]) : null; }; const dio = css('padding-top') !== null && /%/.test(f.getAttribute('width') ?? ''); const left = /justify-content:[^;]*(flex-start|left)/.test(st), right = /justify-content:[^;]*(flex-end|right)/.test(st), top = /align-items:[^;]*flex-start/.test(st);
    const w = dio ? css('width') ?? 0 : n('width'), h = dio ? 0 : n('height'); let x0: number, y0: number; const tall = (lines.length - 1) * px * 1.2;
    if (dio) { t.setAttribute('text-anchor', left ? 'start' : right ? 'end' : 'middle'); x0 = (css('margin-left') ?? 0) + (left ? 0 : right ? w : w / 2); y0 = css('padding-top')! + (top ? px : px * 0.35 - tall / 2); const col = /(?:^|[; ])color:\s*(#\w+|rgb\([^)]*\))/.exec(f.innerHTML.replace(/light-dark\(([^,]*(?:\([^)]*\))?[^,]*),[^;]*\)/g, '$1')); if (col) t.setAttribute('fill', col[1]); if (/font-weight:\s*(bold|700)|<b>/.test(f.innerHTML)) t.setAttribute('font-weight', 'bold'); }
    else { x0 = n('x') + (mid ? (w > 1 ? w / 2 : 0) : 2); y0 = n('y') + (h > 1 ? (mid ? h / 2 - tall / 2 + px * 0.35 : px) : px * 0.35); }
    lines.forEach((l, i) => { const s = d.createElementNS(NSVG, 'tspan'); s.setAttribute('x', String(x0)); s.setAttribute('y', String(y0 + i * px * 1.2)); s.textContent = l; t.append(s); }); f.replaceWith(t);
  }
  const unit = (v: string | null) => { const m = /^\s*([\d.]+)\s*(px|pt|in|cm|mm|pc|em)?\s*$/.exec(v ?? ''); return m ? Number(m[1]) * ({ pt: 4 / 3, in: 96, cm: 37.8, mm: 3.78, pc: 16, em: 16 } as Record<string, number>)[m[2]] || Number(m[1]) : 0; };
  let w = unit(el.getAttribute('width')), h = unit(el.getAttribute('height')); const vb = (el.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) { if (!w && !h) { w = vb[2]; h = vb[3]; } else if (!w) w = (h * vb[2]) / vb[3]; else if (!h) h = (w * vb[3]) / vb[2]; }
  else if (!w || !h) { const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-9999px;visibility:hidden'; const live = document.importNode(el, true) as SVGSVGElement; host.append(live); document.body.append(host); const b = live.getBBox(); host.remove(); const p = 2; el.setAttribute('viewBox', `${b.x - p} ${b.y - p} ${b.width + 2 * p || 300} ${b.height + 2 * p || 150}`); w = b.width + 2 * p || 300; h = b.height + 2 * p || 150; }
  else el.setAttribute('viewBox', `0 0 ${w} ${h}`);
  el.setAttribute('width', String(w)); el.setAttribute('height', String(h)); if (!el.getAttribute('xmlns')) el.setAttribute('xmlns', NSVG); if (raw) for (const k of ['width', 'height', 'viewBox', 'xmlns']) raw.setAttribute(k, el.getAttribute(k)!); return { el, w, h, html: raw && new XMLSerializer().serializeToString(raw) };
}
let ents: Record<string, string> = {};

async function fromSvg(src: string, orig: { name: string; mime: string; data?: Uint8Array }): Promise<Picture> {
  const s = cleanSvg(src), text = new XMLSerializer().serializeToString(s.el); const wide = Math.min(4300, Math.max(2400, s.w)), k = Math.min(wide / s.w, 6000 / s.h);
  // The untouched source is drawn when it holds HTML labels, since the browser sets those exactly.
  let img: HTMLImageElement; try { img = await decode(dataUrl(s.html ?? text)); } catch { img = await decode(dataUrl(text)); }
  const [c, g] = canvasOf(s.w * k, s.h * k); g.drawImage(img, 0, 0, c.width, c.height); const png = await encode(c);
  const pdf = await toPdf(s.el, s.w, s.h).catch(() => null); const same = pdf && (await alike(pdf, c).catch(() => false));
  const keep = orig.data ?? (same || !s.html ? new TextEncoder().encode(text) : undefined); const o = keep && { name: orig.name, mime: orig.mime, data: keep };
  return same ? { ext: '.pdf', mime: 'application/pdf', data: pdf, w: c.width, h: c.height, preview: png, orig: o } : { ext: '.png', mime: 'image/png', data: png, w: c.width, h: c.height, orig: o };
}
const FONTS = ['sans-r', 'sans-b', 'sans-i', 'sans-z', 'serif-r', 'serif-b', 'serif-i', 'serif-z'];
let fonts: Promise<[string, string][]> | null = null;
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
/** Vector PDF with every font embedded, as IEEE asks. */
async function toPdf(el: SVGSVGElement, w: number, h: number): Promise<Uint8Array> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const list = await (fonts ??= Promise.all(FONTS.map(async (f) => [f, b64(new Uint8Array(await (await fetch(new URL(`fonts/${f}.ttf`, document.baseURI))).arrayBuffer()))] as [string, string])));
  const pw = 300, ph = (300 * h) / w; const pdf = new jsPDF({ unit: 'pt', format: [pw, ph], orientation: pw > ph ? 'l' : 'p', compress: true, putOnlyUsedFonts: true }); pdf.setCreationDate(new Date(Date.UTC(1980, 0, 1))); pdf.setFileId('0'.repeat(32));
  const used = el.outerHTML; const st: Record<string, [string, number]> = { r: ['normal', 400], b: ['bold', 700], i: ['italic', 400], z: ['bolditalic', 700] };
  for (const [f, data] of list) { const [fam, s] = f.split('-'); pdf.addFileToVFS(`${f}.ttf`, data); pdf.addFont(`${f}.ttf`, fam === 'sans' ? 'PaperSans' : 'PaperSerif', st[s][0]); } void used;
  const copy = el.cloneNode(true) as SVGSVGElement; const face = (v: string) => (/times|serif(?!-)|roman|cambria|georgia|garamond|cmr|stix|song|宋/i.test(v.replace(/sans-serif/gi, '')) ? 'PaperSerif' : 'PaperSans');
  for (const e of [copy, ...copy.querySelectorAll('*')]) { const f = e.getAttribute('font-family'); if (f) e.setAttribute('font-family', face(f)); const s = e.getAttribute('style'); if (s && /font/.test(s)) e.setAttribute('style', s.replace(/font-family:\s*([^;]+)/g, (_m, v) => `font-family: ${face(v)}`)); }
  for (const s of copy.querySelectorAll('style')) s.textContent = (s.textContent ?? '').replace(/font-family:\s*([^;}]+)/g, (_m, v) => `font-family: ${face(v)}`);
  if (!copy.getAttribute('font-family')) copy.setAttribute('font-family', 'PaperSerif');
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden'; host.append(copy); document.body.append(host);
  try { await svg2pdf(copy, pdf, { x: 0, y: 0, width: pw, height: ph }); } finally { host.remove(); }
  return new Uint8Array(pdf.output('arraybuffer'));
}
/** True when the vector file looks like the drawing on screen; otherwise the exact picture is used. */
async function alike(pdf: Uint8Array, c: HTMLCanvasElement): Promise<boolean> {
  const r = await rasterPdf(pdf.slice(), 900); const W = 150, H = Math.max(20, Math.round((150 * c.height) / c.width)); const px = (s: HTMLCanvasElement) => { const [t, g] = canvasOf(W, H); g.drawImage(s, 0, 0, W, H); void t; return g.getImageData(0, 0, W, H).data; };
  const a = px(c), b = px(r.c); let ink = 0, diff = 0, worst = 0; const B = 10, cell = new Map<number, [number, number]>();
  for (let i = 0; i < a.length; i += 4) { const x = (i / 4) % W, y = Math.floor(i / 4 / W); let d = 0, n = 0; for (let k = 0; k < 3; k++) { d += a[i + k] - b[i + k]; n += 255 - a[i + k]; } const id = Math.floor(y / B) * 1000 + Math.floor(x / B); const e = cell.get(id) ?? [0, 0]; e[0] += d / 3; e[1] += n / 3; cell.set(id, e); ink += n / 3; diff += Math.abs(d) / 3; }
  // Each 10 × 10 patch must hold about as much ink in both.
  for (const [d] of cell.values()) worst = Math.max(worst, Math.abs(d) / (B * B)); if (location.search.includes('debug')) console.log('vector check', ink, diff / Math.max(ink, 1), worst);
  return diff <= Math.max(ink * 0.6, 200) && worst < 22;
}
export async function rasterPdf(data: Uint8Array, width: number) {
  const { pdfjs } = await import('./pdfjs'); const task = pdfjs.getDocument({ data }); const doc = await task.promise; const page = await doc.getPage(1); const v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: Math.min(12, width / v1.width) });
  const [c] = canvasOf(v.width, v.height); await page.render({ canvas: c, viewport: v }).promise; await task.destroy(); return { c };
}
