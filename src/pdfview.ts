import { pdfjs } from './pdfjs';
type Doc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

/** Real LaTeX pages. New builds are drawn off screen and swapped in, so the pane never flashes. */
export class PdfView {
  private doc: Doc | null = null; private pages: HTMLElement[] = []; private drawn: number[] = []; private gen = 0; private visible = new Set<number>(); private io: IntersectionObserver; zoom = 0; /** `page` shows whole pages, beside each other when there is room. */ fit: 'width' | 'page' = 'width';
  constructor(private host: HTMLElement, private onText: (s: string) => void) {
    this.io = new IntersectionObserver((es) => { for (const e of es) { const i = this.pages.indexOf(e.target as HTMLElement); if (e.isIntersecting) { this.visible.add(i); void this.draw(i); } else this.visible.delete(i); } }, { root: host, rootMargin: '300px' });
    new ResizeObserver(() => { clearTimeout(this.t); this.t = setTimeout(() => this.layout(), 120); }).observe(host);
    host.addEventListener('dblclick', (e) => void this.pick(e));
  }
  private t: ReturnType<typeof setTimeout> | undefined; private w = 0; private sizes: { width: number; height: number }[] = [];
  get count() { return this.doc?.numPages ?? 0; }
  async show(data: Uint8Array) {
    const doc = await pdfjs.getDocument({ data: data.slice() }).promise; const old = this.doc; this.doc = doc; this.gen++;
    this.sizes = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => { const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 }); return { width: v.width, height: v.height }; }));
    while (this.pages.length < doc.numPages) { const d = document.createElement('div'); d.className = 'pdfpage'; this.host.append(d); this.pages.push(d); this.drawn.push(-1); this.io.observe(d); }
    while (this.pages.length > doc.numPages) { const d = this.pages.pop()!; this.io.unobserve(d); d.remove(); this.drawn.pop(); this.visible.delete(this.pages.length); }
    this.layout(true); await Promise.all([...this.visible].map((i) => this.draw(i))); void old?.loadingTask.destroy();
  }
  layout(force = false) {
    let full = this.host.clientWidth - 32; const s0 = this.sizes[0]; if (this.fit === 'page' && s0) full = Math.min(full, ((this.host.clientHeight - 32) * s0.width) / s0.height);
    const w = Math.max(200, full * (this.zoom || 1)); if (!force && Math.abs(w - this.w) < 1) return; const changed = Math.abs(w - this.w) >= 1; this.w = w; if (changed) this.gen++;
    this.pages.forEach((p, i) => { const s = this.sizes[i]; if (!s) return; p.style.width = `${w}px`; p.style.height = `${(w * s.height) / s.width}px`; }); for (const i of this.visible) void this.draw(i);
  }
  /** The page at the top of the window, and how far down it that is. */
  place(): [number, number] { const y = this.host.scrollTop, o = this.pages[0]?.offsetTop ?? 0, i = this.pages.findIndex((p) => p.offsetTop - o + p.offsetHeight > y), p = this.pages[i]; return p ? [i, (y - p.offsetTop + o) / p.offsetHeight] : [0, 0]; }
  goTo([i, part]: [number, number]) { const p = this.pages[i]; if (p) this.host.scrollTop = p.offsetTop - this.pages[0].offsetTop + part * p.offsetHeight; }
  private async draw(i: number) {
    const doc = this.doc, gen = this.gen; if (!doc || i < 0 || this.drawn[i] === gen || i >= doc.numPages) return; this.drawn[i] = gen;
    try {
      const page = await doc.getPage(i + 1); const v = page.getViewport({ scale: (this.w / this.sizes[i].width) * Math.min(3, window.devicePixelRatio || 1) });
      const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
      await page.render({ canvas: c, viewport: v }).promise; if (gen === this.gen && this.pages[i]) this.pages[i].replaceChildren(c);
    } catch { if (this.drawn[i] === gen) this.drawn[i] = -1; }
  }
  private async pick(e: MouseEvent) { const t = await this.textAt(e.clientX, e.clientY); if (t) this.onText(t); }
  /** Tells which words are under the mouse, or in the upper part of the window while the page moves; `click` when they were clicked. */
  watch(on: () => boolean, tell: (text: string, click: boolean) => void) {
    let at: [number, number] | null = null, last = 0, t: ReturnType<typeof setTimeout> | undefined; const send = async (x: number, y: number, click: boolean) => { last = performance.now(); const s = await this.textAt(x, y, 100).catch(() => ''); if (s && on()) tell(s, click); };
    this.host.addEventListener('pointermove', (e) => { at = [e.clientX, e.clientY]; if (on() && performance.now() - last > 400) void send(...at, false); }); this.host.addEventListener('pointerleave', () => { at = null; });
    this.host.addEventListener('click', (e) => { if (on()) void send(e.clientX, e.clientY, true); });
    this.host.addEventListener('scroll', () => { if (!on()) return; clearTimeout(t); t = setTimeout(() => { const r = this.host.getBoundingClientRect(), p = at ?? [r.left + r.width * 0.3, r.top + r.height * 0.35]; void send(p[0], p[1], false); }, 350); }, { passive: true });
  }
  /** The line of text at a point of the window, or nothing. With a longer reach, an equation or a figure gives the words beside it. */
  private async textAt(cx: number, cy: number, reach = 30): Promise<string> {
    const i = this.pages.findIndex((p) => { const r = p.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom; }); if (i < 0 || !this.doc) return ''; const page = await this.doc.getPage(i + 1); const v = page.getViewport({ scale: 1 }); const r = this.pages[i].getBoundingClientRect();
    const [x, y] = v.convertToPdfPoint(((cx - r.left) / r.width) * v.width, ((cy - r.top) / r.height) * v.height); let best = '', d = 1e9;
    for (const it of (await page.getTextContent()).items) { if (!('str' in it) || it.str.trim().length < 3) continue; const tx = it.transform[4], ty = it.transform[5]; const dx = x < tx ? tx - x : x > tx + it.width ? x - tx - it.width : 0; const q = Math.hypot(dx, (y - ty - 3) * 2); if (q < d) { d = q; best = it.str; } }
    return d < reach ? best : '';
  }
}
