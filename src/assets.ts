export interface Asset {
  name: string; mime: string; data: Uint8Array; w: number; h: number;
  /** PNG shown on screen and placed in Word when the original is PDF. */
  preview?: Uint8Array;
  /** A drawing with so many parts that it is kept as a picture. */
  big?: boolean;
  /** The file as it was given, when Word can show it better than our conversion. */
  orig?: { name: string; mime: string; data: Uint8Array };
}

export class Assets {
  /** Of its own: a picture in another version of the paper can have the same name. */ private urls = new Map<string, string>();
  map = new Map<string, Asset>();
  get(name: string) { return this.map.get(name); }
  url(name: string): string {
    const a = this.map.get(name); if (!a) return '';
    let u = this.urls.get(name);
    if (!u) { u = URL.createObjectURL(new Blob([(a.preview ?? a.data) as BlobPart], { type: a.preview ? 'image/png' : a.mime })); this.urls.set(name, u); }
    return u;
  }
  clear() { for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); this.map.clear(); }
  /** A short content tag keeps same-named pictures from different papers apart. */
  uniqueName(file: string, data: Uint8Array): string {
    let h = 5381; for (let i = 0, d = Math.max(1, data.length >> 14); i < data.length; i += d) h = (h * 33 + data[i]) >>> 0; h = (h * 33 + data.length) >>> 0; const tag = h.toString(36).slice(-4).padStart(4, '0');
    const m = /^(.*?)(\.[a-z0-9]+)?$/i.exec(file.split(/[\\/]/).pop()!)!; const ext = (m[2] ?? '.png').toLowerCase();
    // TeX dislikes spaces and extra dots in graphics names.
    const base = m[1].normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'figure';
    let n = `${base.replace(new RegExp(`-${tag}$`), '')}-${tag}${ext}`; const same = this.map.get(n); if (same && same.data.length !== data.length) for (let i = 2; this.map.has(n); i++) n = `${base}-${tag}-${i}${ext}`; return n;
  }
  async add(file: Blob, fileName: string, keepName = false): Promise<string> {
    const { convertPicture } = await import('./pictures'); const { ext, ...p } = await convertPicture(new Uint8Array(await file.arrayBuffer()), fileName, file.type);
    const n = keepName ? fileName.split('/').pop()!.replace(/\.\w+$/, '') + ext : this.uniqueName(fileName.replace(/\.\w+$/, '') + ext, p.data);
    this.put({ name: n, ...p }); return n;
  }
  put(a: Asset) { const u = this.urls.get(a.name); if (u) { URL.revokeObjectURL(u); this.urls.delete(a.name); } this.map.set(a.name, a); }
}
export const guessMime = (n: string) => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', emf: 'image/x-emf', wmf: 'image/x-wmf', tif: 'image/tiff', tiff: 'image/tiff' })[n.split('.').pop()!.toLowerCase()] ?? '';
