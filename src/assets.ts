export interface Asset {
  name: string; mime: string; data: Uint8Array; w: number; h: number;
  /** PNG shown on screen and placed in Word when the original is PDF. */
  preview?: Uint8Array;
  /** The file as it was given, when Word can show it better than our conversion. */
  orig?: { name: string; mime: string; data: Uint8Array };
}
const urls = new Map<string, string>();

export class Assets {
  map = new Map<string, Asset>();
  get(name: string) { return this.map.get(name); }
  url(name: string): string {
    const a = this.map.get(name); if (!a) return '';
    let u = urls.get(name);
    if (!u) { u = URL.createObjectURL(new Blob([(a.preview ?? a.data) as BlobPart], { type: a.preview ? 'image/png' : a.mime })); urls.set(name, u); }
    return u;
  }
  clear() { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); this.map.clear(); }
  /** A short content tag keeps same-named pictures from different papers apart. */
  uniqueName(file: string, data: Uint8Array): string {
    let h = 5381; for (let i = 0, d = Math.max(1, data.length >> 14); i < data.length; i += d) h = (h * 33 + data[i]) >>> 0; h = (h * 33 + data.length) >>> 0; const tag = h.toString(36).slice(-4).padStart(4, '0');
    const m = /^(.*?)(\.[a-z0-9]+)?$/i.exec(file.split(/[\\/]/).pop()!)!; const ext = (m[2] ?? '.png').toLowerCase();
    // TeX dislikes spaces and extra dots in graphics names.
    const base = m[1].normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'figure';
    let n = `${base.replace(new RegExp(`-${tag}$`), '')}-${tag}${ext}`; const same = this.map.get(n); if (same && same.data.length !== data.length) for (let i = 2; this.map.has(n); i++) n = `${base}-${tag}-${i}${ext}`; return n;
  }
  async add(file: Blob, fileName: string, keepName = false): Promise<string> {
    let data = new Uint8Array(await file.arrayBuffer()); let name = fileName; let mime = file.type || guess(fileName);
    if (mime === 'application/pdf') {
      const r = await rasterPdf(data.slice()); const n = keepName ? name.split('/').pop()! : this.uniqueName(name, data);
      this.put({ name: n, mime, data, w: r.w, h: r.h, preview: r.png }); return n;
    }
    if (!/^image\//.test(mime)) throw new Error(`“${fileName}” is not an image or PDF. Save it as PNG, JPG, SVG or PDF first.`);
    const img = await loadImage(new Blob([data], { type: mime })); let w = img.naturalWidth, h = img.naturalHeight;
    if (mime !== 'image/png' && mime !== 'image/jpeg' || isInterlacedOdd(data, mime)) {
      const scale = mime === 'image/svg+xml' ? Math.max(1, 2400 / (w || 800)) : 1; w = Math.round((w || 800) * scale); h = Math.round((h || 600) * scale);
      data = new Uint8Array(await (await toPng(img, w, h)).arrayBuffer()); mime = 'image/png'; name = name.replace(/\.\w+$/, '') + '.png';
    }
    const n = keepName ? name.split('/').pop()! : this.uniqueName(name, data); this.put({ name: n, mime, data, w, h }); return n;
  }
  put(a: Asset) { const u = urls.get(a.name); if (u) { URL.revokeObjectURL(u); urls.delete(a.name); } this.map.set(a.name, a); }
}
/** 16-bit PNGs are the one PNG kind Word and pdfTeX disagree about. */
const isInterlacedOdd = (d: Uint8Array, mime: string) => mime === 'image/png' && d[24] === 16;
const guess = (n: string) => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' })[n.split('.').pop()!.toLowerCase()] ?? '';
export const guessMime = guess;

async function loadImage(b: Blob): Promise<HTMLImageElement> {
  const u = URL.createObjectURL(b); const img = new Image(); img.src = u;
  try { await img.decode(); } catch { throw new Error('This image could not be read.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  return img;
}
function toPng(img: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Image conversion failed'))), 'image/png'));
}
async function rasterPdf(data: Uint8Array) {
  const { pdfjs } = await import('./pdfjs'); const task = pdfjs.getDocument({ data }); const doc = await task.promise; const page = await doc.getPage(1);
  const v1 = page.getViewport({ scale: 1 }); const v = page.getViewport({ scale: Math.min(8, 2100 / v1.width) });
  const canvas = document.createElement('canvas'); canvas.width = Math.round(v.width); canvas.height = Math.round(v.height);
  await page.render({ canvas, viewport: v }).promise;
  const b = await new Promise<Blob>((ok) => canvas.toBlob((x) => ok(x!), 'image/png')); await task.destroy();
  return { w: canvas.width, h: canvas.height, png: new Uint8Array(await b.arrayBuffer()) };
}
