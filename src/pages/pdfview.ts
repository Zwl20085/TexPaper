import { pdfjs } from './pdfjs';
export type Doc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
/** One page on screen. In a book the pages can come from several builds: the whole, and the chapter that was just changed. */
interface Sheet {
  el: HTMLElement;
  doc: Doc;
  n: number;
  width: number;
  height: number;
  /** Counts up when other content belongs here. */ want: number;
  drawn: number;
}
/** Takes the place of `count` pages from page `at` on. */
export interface Splice {
  at: number;
  count: number;
}

/** Real LaTeX pages. New builds are drawn off screen and swapped in, so the pane never flashes. */
export class PdfView {
  private sheets: Sheet[] = [];
  private visible = new Set<HTMLElement>();
  private io: IntersectionObserver;
  private w = 0;
  /** Dots of the screen for each pixel: another one when the window moves to another screen. */
  private dpr = devicePixelRatio;
  private t: ReturnType<typeof setTimeout> | undefined;
  private tick = 0;
  zoom = 0;
  /** `page` shows whole pages, beside each other when there is room. */ fit: 'width' | 'page' = 'width';
  /** Reads the new pages before they are swapped in; what it returns runs in the same moment as the swap. */ ready:
    ((doc: Doc, seen: number[], tag: unknown, into: Splice | null) => Promise<() => void>) | null = null;
  onLayout: (() => void) | null = null;
  onSeen: ((i: number) => void) | null = null;
  /** While somebody types, the page with the cursor comes first and the others follow. */ first:
    (() => number) | null = null;
  constructor(
    readonly host: HTMLElement,
    private onText: (s: string) => void,
  ) {
    this.io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          const el = e.target as HTMLElement;
          if (!e.isIntersecting) {
            this.visible.delete(el);
            continue;
          }
          this.visible.add(el);
          const s = this.sheets.find((x) => x.el === el);
          if (s) {
            void this.draw(s);
            this.onSeen?.(this.sheets.indexOf(s));
          }
        }
        this.tidy();
      },
      { root: host, rootMargin: '300px' },
    );
    const soon = () => {
      clearTimeout(this.t);
      this.t = setTimeout(() => this.layout(), 120);
    };
    new ResizeObserver(soon).observe(host);
    // The pages can keep their size on a sharper screen, and are drawn again all the same.
    const dots = () =>
      matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
        'change',
        () => {
          dots();
          soon();
        },
        { once: true },
      );
    dots();
    host.addEventListener('dblclick', (e) => void this.pick(e));
  }
  get count() {
    return this.sheets.length;
  }
  page(i: number): HTMLElement | undefined {
    return this.sheets[i]?.el;
  }
  size(i: number): { width: number; height: number } | undefined {
    return this.sheets[i];
  }
  source(i: number): { doc: Doc; n: number } | undefined {
    return this.sheets[i];
  }
  canvas(i: number) {
    return this.sheets[i]?.el.querySelector<HTMLCanvasElement>(':scope > canvas') ?? null;
  }
  indexOf(e: Node) {
    return this.sheets.findIndex((p) => p.el.contains(e));
  }
  isSeen(i: number) {
    return !!this.sheets[i] && this.visible.has(this.sheets[i].el);
  }

  private turn: Promise<void> = Promise.resolve();
  private asked = 0;
  /** Builds can come faster than pages are drawn: then only the newest is shown. */
  show(data: Uint8Array, tag?: unknown, into?: () => Splice | null): Promise<void> {
    const mine = ++this.asked;
    return (this.turn = this.turn
      .catch(() => {})
      .then(() => {
        const where = into?.() ?? null;
        return mine === this.asked && !(into && !where) ? this.swap(data, tag, where) : undefined;
      }));
  }
  private async swap(data: Uint8Array, tag: unknown, into: Splice | null) {
    const doc = await pdfjs.getDocument({ data: data.slice() }).promise,
      at = into?.at ?? 0,
      n = doc.numPages,
      dims = async (i: number) => {
        const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
        return { width: v.width, height: v.height };
      };
    // All pages of a long book have one size.
    const one = n > 60 ? await dims(0) : null,
      sizes = one
        ? Array.from({ length: n }, () => one)
        : await Promise.all(Array.from({ length: n }, (_, i) => dims(i)));
    const old = this.sheets.length > 0,
      gone = into?.count ?? this.sheets.length,
      w = this.w,
      all = this.sheets
        .map((s, i) => [s, i - at] as const)
        .filter(([s, i]) => i >= 0 && i < Math.min(n, gone) && this.visible.has(s.el))
        .map(([, i]) => i),
      top = (this.first?.() ?? -1) - at,
      seen = all.includes(top) ? [top] : all,
      kept = new Map<number, HTMLCanvasElement>();
    if (old)
      await Promise.all(
        seen.map(async (i) => {
          try {
            kept.set(i, await this.paint(doc, i, w, sizes[i].width));
          } catch {
            /* drawn below */
          }
        }),
      );
    const commit = await this.ready?.(doc, seen.length ? seen : [0], tag, into);
    // Another width that the timer has not seen yet: taken over while the old pages can still tell the place.
    this.layout();
    const was = this.sheets.slice(at, at + gone),
      tail = this.sheets.slice(at + gone),
      docs = new Set(this.sheets.map((s) => s.doc));
    const now = sizes.map((z, i): Sheet => {
      const el = was[i]?.el ?? document.createElement('div');
      if (!was[i]) el.className = 'pdfpage';
      const want = ++this.tick,
        c = this.w === w ? kept.get(i) : undefined;
      if (c) this.put(el, c);
      return { el, doc, n: i, ...z, want, drawn: c ? want : -1 };
    });
    for (const s of was.slice(n)) {
      this.io.unobserve(s.el);
      this.visible.delete(s.el);
      s.el.remove();
    }
    const fresh = now.slice(was.length);
    if (fresh.length) {
      const before = tail[0]?.el ?? null;
      for (const s of fresh) this.host.insertBefore(s.el, before);
    }
    this.sheets = [...this.sheets.slice(0, at), ...now, ...tail];
    this.layout(true);
    for (const s of fresh) this.io.observe(s.el);
    commit?.();
    for (const s of this.sheets) docs.delete(s.doc);
    await Promise.all(this.sheets.filter((s) => this.visible.has(s.el)).map((s) => this.draw(s)));
    for (const d of docs) void d.loadingTask.destroy();
  }
  layout(force = false) {
    // Out of sight there is no width to fit. The pages keep theirs, and with it the place somebody was reading.
    const hidden = !this.host.clientWidth;
    if (hidden && !force) return;
    let full = this.host.clientWidth - 32;
    const s0 = this.sheets[0];
    if (this.fit === 'page' && s0) full = Math.min(full, ((this.host.clientHeight - 32) * s0.width) / s0.height);
    const w = hidden ? this.w || 200 : Math.max(200, full * (this.zoom || 1)),
      changed = Math.abs(w - this.w) >= 1 || devicePixelRatio !== this.dpr;
    if (!force && !changed) return;
    const at = force ? null : this.place();
    this.w = w;
    this.dpr = devicePixelRatio;
    for (const s of this.sheets) {
      if (changed) s.want = ++this.tick;
      const a = `${w}px`,
        b = `${(w * s.height) / s.width}px`;
      if (s.el.style.width !== a) s.el.style.width = a;
      if (s.el.style.height !== b) s.el.style.height = b;
      if (this.visible.has(s.el)) void this.draw(s);
    }
    if (at) this.goTo(at);
    this.onLayout?.();
  }
  /** The page at the top of the window, and how far down it that is. */
  place(): [number, number] {
    const y = this.host.scrollTop,
      o = this.sheets[0]?.el.offsetTop ?? 0,
      i = this.sheets.findIndex((p) => p.el.offsetTop - o + p.el.offsetHeight > y),
      p = this.sheets[i]?.el;
    return p ? [i, (y - p.offsetTop + o) / p.offsetHeight] : [0, 0];
  }
  goTo([i, part]: [number, number]) {
    const p = this.sheets[i]?.el;
    if (p) this.host.scrollTop = p.offsetTop - this.sheets[0].el.offsetTop + part * p.offsetHeight;
  }
  private async draw(s: Sheet) {
    if (s.drawn === s.want) return;
    const want = (s.drawn = s.want);
    try {
      const c = await this.paint(s.doc, s.n, this.w, s.width);
      if (s.want === want && this.sheets.includes(s)) this.put(s.el, c);
    } catch {
      if (s.drawn === want) s.drawn = -1;
    }
  }
  /** Pictures of pages far away are given back, or a long book would fill the memory. */
  private tidy() {
    const far = this.sheets.filter((s) => !this.visible.has(s.el) && s.drawn >= 0 && s.el.querySelector('canvas'));
    if (far.length <= 12) return;
    const mid = this.sheets.findIndex((s) => this.visible.has(s.el));
    if (mid < 0) return;
    far.sort((a, b) => Math.abs(this.sheets.indexOf(b) - mid) - Math.abs(this.sheets.indexOf(a) - mid));
    for (const s of far.slice(0, far.length - 12)) {
      s.el.querySelector('canvas')!.remove();
      s.drawn = -1;
    }
  }
  private put(el: HTMLElement, c: HTMLCanvasElement) {
    el.querySelector(':scope > canvas')?.remove();
    el.prepend(c);
  }
  private async paint(doc: Doc, i: number, w: number, width: number) {
    const page = await doc.getPage(i + 1),
      v = page.getViewport({ scale: (w / width) * Math.min(3, window.devicePixelRatio || 1) }),
      c = document.createElement('canvas');
    c.width = Math.round(v.width);
    c.height = Math.round(v.height);
    await page.render({ canvas: c, viewport: v }).promise;
    return c;
  }
  private async pick(e: MouseEvent) {
    const t = await this.textAt(e.clientX, e.clientY);
    if (t) this.onText(t);
  }
  /** Tells which words are under the mouse, or in the upper part of the window while the page moves; `click` when they were clicked. */
  watch(on: () => boolean, tell: (text: string, click: boolean, x: number, y: number) => void) {
    let at: [number, number] | null = null,
      last = 0,
      t: ReturnType<typeof setTimeout> | undefined;
    const send = async (x: number, y: number, click: boolean) => {
      last = performance.now();
      const s = await this.textAt(x, y, 100).catch(() => '');
      if (s && on()) tell(s, click, x, y);
    };
    this.host.addEventListener('pointermove', (e) => {
      at = [e.clientX, e.clientY];
      if (on() && performance.now() - last > 400) void send(...at, false);
    });
    this.host.addEventListener('pointerleave', () => {
      at = null;
    });
    this.host.addEventListener('click', (e) => {
      if (on()) void send(e.clientX, e.clientY, true);
    });
    this.host.addEventListener(
      'scroll',
      () => {
        if (!on()) return;
        clearTimeout(t);
        t = setTimeout(() => {
          const r = this.host.getBoundingClientRect(),
            p = at ?? [r.left + r.width * 0.3, r.top + r.height * 0.35];
          void send(p[0], p[1], false);
        }, 350);
      },
      { passive: true },
    );
  }
  /** The line of text at a point of the window, or nothing. With a longer reach, an equation or a figure gives the words beside it. */
  private async textAt(cx: number, cy: number, reach = 30): Promise<string> {
    const p = this.sheets.find(({ el }) => {
      const r = el.getBoundingClientRect();
      return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
    });
    if (!p) return '';
    const r = p.el.getBoundingClientRect(),
      page = await p.doc.getPage(p.n + 1);
    const v = page.getViewport({ scale: 1 });
    const [x, y] = v.convertToPdfPoint(((cx - r.left) / r.width) * v.width, ((cy - r.top) / r.height) * v.height);
    let best = '',
      d = 1e9;
    for (const it of (await page.getTextContent()).items) {
      if (!('str' in it) || it.str.trim().length < 3) continue;
      const tx = it.transform[4],
        ty = it.transform[5];
      const dx = x < tx ? tx - x : x > tx + it.width ? x - tx - it.width : 0;
      const q = Math.hypot(dx, (y - ty - 3) * 2);
      if (q < d) {
        d = q;
        best = it.str;
      }
    }
    return d < reach ? best : '';
  }
}
