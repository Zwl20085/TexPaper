/** Editing on the finished LaTeX page. The paper itself stays in the editor, which also gets every key; this file shows the cursor, the selection and the newest letters on the page until LaTeX has set it again. */
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection, type EditorState, type Selection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { pdfjs } from './pdfjs';
import type { Mapping } from 'prosemirror-transform';
import type { Doc, PdfView, Splice } from './pdfview';
import { fold, PageMap, readInk, type Ops, type PageInk, type Scope, type Spot } from './pagemap';

/** What a build was made from. A whole book has one part for each chapter, so that only the chapters somebody works on are read. */
export interface Made {
  doc: PMNode;
  scope: Scope;
  parts: { from: number; to: number; page: number; count: number }[];
  /** Only this part of what is on screen was built anew. */ slot?: number;
}
interface Part {
  /** The chapter as printed, with places counted from its start. */ doc: PMNode;
  scope: Scope;
  /** Where it stands in the paper now. */ from: number;
  to: number;
  page: number;
  count: number;
  inks: Map<number, PageInk>;
  map: PageMap | null;
  gap: Gap | null;
  reading: Promise<void> | null;
}
const cut = (d: PMNode, from: number, to: number): PMNode => {
  if (from <= 0 && to >= d.content.size) return d;
  const l: PMNode[] = [];
  d.forEach((n, o) => {
    if (o >= from && o < to) l.push(n);
  });
  return d.type.create(d.attrs, Fragment.fromArray(l));
};
interface Host {
  view(): EditorView;
  /** Double-click on something that has its own dialog. */ open(pos: number, n: PMNode): void;
  /** A plain click. */ click(pos: number, node: boolean): void;
  /** A click on a work in the list of the chapter that starts at `from`. */ ref(from: number, no: number): void;
  menu(x: number, y: number): void;
  alone(): boolean;
  /** Puts the cursor somewhere else, maybe into another chapter; the pages on screen stay. */ move(
    tr: Transaction,
  ): void;
}
interface Item {
  c: string;
  pos: number;
  n: PMNode;
  del: boolean;
  ins: boolean;
}
/** How the paper differs from the page that is shown: one stretch, with what was taken out and put in. */
interface Gap {
  from: number;
  to: number;
  newTo: number;
  fresh: Item[];
  /** Letters that are still there, but struck now. */ struck: number[];
}

const has = (n: PMNode, k: string) => n.marks.some((m) => m.type.name === k);
function items(doc: PMNode, from: number, to: number): Item[] | null {
  const o: Item[] = [];
  let many = 0;
  doc.nodesBetween(from, to, (n, p) => {
    if (many > 4000) return false;
    if (n.isText) {
      const a = Math.max(from, p),
        b = Math.min(to, p + n.nodeSize),
        del = has(n, 'del'),
        ins = has(n, 'ins');
      many += b - a;
      for (let i = a; i < b; i++) o.push({ c: n.text![i - p], pos: i, n, del, ins });
      return false;
    }
    if (n.isInline) {
      o.push({ c: '\ufffc', pos: p, n, del: has(n, 'del'), ins: has(n, 'ins') });
      return false;
    }
    if (p >= from) o.push({ c: '\n', pos: p, n, del: false, ins: false });
    if (p + n.nodeSize <= to && !n.isTextblock && n.isAtom) return false;
    return true;
  });
  return many > 4000 ? null : o;
}
export function gapOf(was: PMNode, now: PMNode): Gap | null {
  if (was === now) return null;
  const from = was.content.findDiffStart(now.content);
  if (from === null) return null;
  let { a, b } = was.content.findDiffEnd(now.content)!;
  const over = from - Math.min(a, b);
  if (over > 0) {
    a += over;
    b += over;
  }
  const old = items(was, from, a),
    cur = items(now, from, b),
    whole: Gap = { from, to: a, newTo: b, fresh: [], struck: [] };
  if (!old || !cur) return whole;
  const like = (x: Item, y: Item) =>
    x.c === y.c &&
    (x.c === '\n'
      ? x.n.type === y.n.type
      : x.n.isText || (x.n.type === y.n.type && JSON.stringify(x.n.attrs) === JSON.stringify(y.n.attrs)));
  let p = 0;
  while (p < old.length && p < cur.length && like(old[p], cur[p]) && old[p].pos === cur[p].pos) p++;
  let s = 0;
  while (
    s < old.length - p &&
    s < cur.length - p &&
    like(old[old.length - 1 - s], cur[cur.length - 1 - s]) &&
    a - old[old.length - 1 - s].pos === b - cur[cur.length - 1 - s].pos
  )
    s++;
  const struck: number[] = [];
  const look = (i: number, j: number) => {
    if (cur[j].del && !old[i].del) struck.push(old[i].pos);
  };
  for (let i = 0; i < p; i++) look(i, i);
  for (let i = 0; i < s; i++) look(old.length - 1 - i, cur.length - 1 - i);
  struck.sort((x, y) => x - y);
  const gap: Gap = {
    from:
      p < old.length - s ? old[p].pos : p < cur.length - s ? cur[p].pos : s && old.length ? old[old.length - s].pos : a,
    to: s ? old[old.length - s].pos : a,
    newTo: s ? cur[cur.length - s].pos : b,
    fresh: cur.slice(p, cur.length - s),
    struck,
  };
  gap.from = Math.min(gap.from, gap.to);
  return gap;
}

const FACE = '"Times New Roman", "Liberation Serif", Times, SimSun, "Songti SC", "Noto Serif CJK SC", serif',
  HAN = /[\u2e80-\u9fff\uff00-\uffef]/;
/** The newest letters and what follows them, broken into lines the way the finished page will roughly have them. */
interface Flow {
  at: Spot;
  /** Where the old rest of the line began. */ end: number;
  col: { x0: number; x1: number; bottom: number };
  /** Lines more than before, and their distance. */ more: number;
  lead: number;
  fresh: { list: Item[]; x: number; y: number; w: number }[];
  rest: { x0: number; x1: number; x: number; y: number }[];
  /** The place after the last new letter. */ last: { x: number; y: number };
}
export class PageEditor {
  private parts: Part[] = [];
  private layers: HTMLElement[] = [];
  private turn = 0;
  private frame = 0;
  private follow = false;
  private log: { doc: PMNode; map: Mapping }[] = [];
  /** The last click was on the page, so keys and the cursor belong there. */ active = false;
  private typing = false;
  private restT: ReturnType<typeof setTimeout> | undefined;
  private goalX: number | null = null;
  private lastSel: Selection | null = null;
  constructor(
    private pdf: PdfView,
    private host: Host,
  ) {
    pdf.ready = (doc, seen, tag, into) => this.prepare(doc, seen, tag as Made | undefined, into);
    pdf.onLayout = () => this.draw();
    pdf.onSeen = (i) => {
      const p = this.partOf(i);
      if (p && !p.map) void this.read(p);
    };
    pdf.first = () => (this.typing && this.on ? (this.spot(this.state.selection.head)?.page ?? -1) : -1);
    const h = pdf.host,
      v = host.view();
    h.addEventListener('pointerdown', (e) => this.down(e));
    h.addEventListener('mousedown', (e) => {
      if (pdf.indexOf(e.target as Node) >= 0) e.preventDefault();
    });
    h.addEventListener('dblclick', (e) => this.double(e));
    h.addEventListener('contextmenu', (e) => {
      if (e.shiftKey) return;
      const at = this.at(e);
      if (!at) return;
      e.preventDefault();
      if (at.ref !== undefined) return;
      const s = this.state,
        sel = s.selection;
      this.active = true;
      if (at.node || sel.empty || at.pos < sel.from || at.pos > sel.to) this.select(at.pos, at.pos, at.node);
      v.focus();
      this.host.menu(e.clientX, e.clientY);
    });
    v.dom.addEventListener('keydown', (e) => this.key(e), true);
    v.dom.addEventListener('focus', () => this.draw());
    v.dom.addEventListener('blur', () => this.draw());
    v.dom.addEventListener('compositionupdate', () => this.draw());
  }
  private get state(): EditorState {
    return this.host.view().state;
  }
  get on() {
    return this.active || this.host.alone();
  }
  /** Another paper is open: the page on screen is not its page. */
  reset() {
    this.parts = [];
    this.log = [];
    this.turn++;
    this.draw();
  }

  // ---------- reading the pages ----------
  private async ink(doc: Doc, i: number, as: number): Promise<PageInk> {
    const page = await doc.getPage(i + 1),
      v = page.getViewport({ scale: 1 });
    type Priv = { _intentStates?: Map<string, { operatorList?: Ops & { lastChunk?: boolean } }> };
    // A page that was just drawn has its commands at hand.
    const drawn = [...((page as unknown as Priv)._intentStates?.values() ?? [])].find(
      (s) => s.operatorList?.lastChunk && s.operatorList.fnArray.length,
    )?.operatorList;
    return readInk(
      (drawn ?? (await page.getOperatorList())) as Ops,
      pdfjs.OPS as unknown as Record<string, number>,
      as,
      v.width,
      v.height,
    );
  }
  private make(p: Part) {
    return new PageMap(
      p.doc,
      [...p.inks.keys()].sort((a, b) => a - b).map((i) => p.inks.get(i)!),
      p.scope,
    );
  }
  private async prepare(doc: Doc, seen: number[], made: Made | undefined, into: Splice | null): Promise<() => void> {
    const turn = ++this.turn,
      at = into?.at ?? 0;
    if (!made) return () => this.reset();
    const fresh = made.parts.map((x): Part => ({
      doc: cut(made.doc, x.from, x.to),
      scope: made.scope,
      from: x.from,
      to: x.to,
      page: at + x.page,
      count: x.count < 0 ? doc.numPages - x.page : x.count,
      inks: new Map(),
      map: null,
      gap: null,
      reading: null,
    }));
    await Promise.all(
      seen.map(async (i) => {
        const p = fresh.find((p) => at + i >= p.page && at + i < p.page + p.count);
        if (p) p.inks.set(at + i - p.page, await this.ink(doc, i, at + i - p.page));
      }),
    );
    for (const p of fresh) if (p.inks.size) p.map = this.make(p);
    return () => {
      const k = this.log.findIndex((x) => x.doc === made.doc),
        since = k >= 0 ? this.log.slice(k + 1) : [];
      for (const p of fresh) for (const x of since) this.move(p, x.map);
      if (!into) {
        this.parts = fresh;
        if (k >= 0) this.log = this.log.slice(k);
      } else {
        this.parts = this.parts.map((p, i) => {
          if (i === made.slot) return fresh[0];
          if (i > made.slot!) p.page += doc.numPages - into.count;
          return p;
        });
      }
      for (const p of this.parts) this.compare(p);
      this.draw();
      for (const p of this.parts) if (p.map) void this.read(p, turn);
    };
  }
  /** Reads all pages of a part, out of sight and one after the other. */
  private read(p: Part, turn = this.turn): Promise<void> {
    if (p.inks.size >= p.count) return Promise.resolve();
    return (p.reading ??= (async () => {
      for (let k = 0; k < p.count; k++) {
        if (!this.parts.includes(p) || (turn !== this.turn && p.map)) return;
        const s = this.pdf.source(p.page + k);
        if (s && !p.inks.has(k)) p.inks.set(k, await this.ink(s.doc, s.n, k));
      }
      if (!this.parts.includes(p)) return;
      p.map = this.make(p);
      this.compare(p);
      this.draw();
    })()
      .catch(() => {})
      .finally(() => {
        p.reading = null;
      }));
  }
  /** Shows the page that has this place of the text. False when it is not among the pages on screen. */
  reveal(pos: number): boolean {
    const p = this.parts.find((p) => pos >= p.from && pos < p.to);
    if (!p) return false;
    const now = this.pdf.place()[0],
      turn = this.turn;
    if (now < p.page || now >= p.page + p.count || pos - p.from < 2) this.pdf.goTo([p.page, 0]);
    if (pos - p.from >= 2)
      void this.read(p).then(() => {
        const s = turn === this.turn && this.parts.includes(p) ? this.spot(pos) : null;
        if (s) this.show(s);
      });
    return true;
  }
  /** The pages of one chapter among those on screen. */
  place(slot: number, of: number): Splice | null {
    const p = this.parts.length === of ? this.parts[slot] : undefined;
    return p ? { at: p.page, count: p.count } : null;
  }
  private move(p: Part, m: Mapping) {
    p.from = p.from ? m.map(p.from, 1) : 0;
    p.to = m.map(p.to, 1);
  }
  private compare(p: Part) {
    if (p.map) p.gap = gapOf(p.doc, cut(this.state.doc, p.from, p.to));
  }
  /** After every change of the paper or of the selection. */
  update(tr?: Transaction) {
    if (tr?.docChanged) {
      this.typing = true;
      clearTimeout(this.restT);
      this.restT = setTimeout(() => {
        this.typing = false;
      }, 1000);
      if (!this.log.length) this.log.push({ doc: tr.before, map: tr.mapping });
      this.log.push({ doc: this.state.doc, map: tr.mapping });
      if (this.log.length > 3000) this.log.splice(0, 1000);
      for (const p of this.parts) {
        this.move(p, tr.mapping);
        this.compare(p);
      }
      this.follow = true;
      this.goalX = null;
    }
    const s = this.state.selection;
    if (!this.lastSel?.eq(s)) {
      this.lastSel = s;
      this.follow = true;
    }
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  // ---------- places ----------
  private partOf(page: number) {
    return this.parts.find((p) => page >= p.page && page < p.page + p.count);
  }
  private partAt(pos: number) {
    return this.parts.find((p) => pos >= p.from && pos < p.to) ?? this.parts.find((p) => pos === p.to);
  }
  private toNew(p: Part, x: number) {
    const g = p.gap;
    return p.from + (!g || x <= g.from ? x : x >= g.to ? x + g.newTo - g.to : g.from);
  }
  private toOld(p: Part, pos: number) {
    const g = p.gap,
      x = Math.max(0, Math.min(pos, p.to) - p.from);
    return !g || x <= g.from ? x : x >= g.newTo ? x + g.to - g.newTo : g.from;
  }
  private at(
    e: Pick<MouseEvent, 'target' | 'clientX' | 'clientY'>,
  ): { pos: number; node: boolean; ref?: number; from?: number } | null {
    let i = this.pdf.indexOf(e.target as Node);
    if (i < 0)
      for (let k = 0; k < this.pdf.count; k++) {
        const r = this.pdf.page(k)!.getBoundingClientRect();
        if (e.clientY >= r.top && e.clientY <= r.bottom) {
          i = k;
          break;
        }
      }
    const p = this.partOf(i),
      el = this.pdf.page(i),
      z = this.pdf.size(i);
    if (!p?.map || !el || !z) return null;
    const r = el.getBoundingClientRect(),
      k = z.width / r.width,
      hit = p.map.hit(i - p.page, (e.clientX - r.left) * k, (e.clientY - r.top) * k);
    return hit && { pos: this.toNew(p, hit.pos), node: hit.node, ref: hit.ref, from: p.from };
  }
  /** The place in the text that is printed at a point of the window. */
  posAt(x: number, y: number) {
    const target = document.elementFromPoint(x, y);
    return target ? (this.at({ target, clientX: x, clientY: y })?.pos ?? null) : null;
  }
  /** The cursor on the page, with the letters typed since the last build. */
  private spot(pos: number): Spot | null {
    const p = this.partAt(pos),
      g = p?.gap;
    if (!p?.map) return null;
    const own = p.map.caret(this.toOld(p, pos)),
      up = (s: Spot | null) => s && { ...s, page: s.page + p.page };
    if (!own || !g) return up(own);
    const e = this.flow(p, g),
      x = pos - p.from;
    if (!e) return up(own);
    if ((x > g.from && x < g.newTo) || (x === g.newTo && x !== g.from)) {
      for (const w of e.fresh) {
        const k = w.list.findIndex((q) => q.pos >= x);
        if (k >= 0) return up({ ...e.at, x: w.x + this.width(w.list.slice(0, k), e.at.size), y: w.y });
      }
      return up({ ...e.at, ...e.last });
    }
    if (x > g.newTo) {
      const [dx, dy] = this.shift(e, own);
      return up({ ...own, x: own.x + dx, y: own.y + dy });
    }
    return up(own);
  }

  // ---------- mouse and keys ----------
  private select(a: number, b: number, node = false) {
    const v = this.host.view(),
      d = v.state.doc,
      at = (p: number) => d.resolve(Math.max(0, Math.min(p, d.content.size)));
    const n = node ? d.nodeAt(a) : null;
    const tr = v.state.tr.setSelection(
      n && !n.isText && NodeSelection.isSelectable(n)
        ? NodeSelection.create(d, a)
        : a === b
          ? TextSelection.near(at(a))
          : TextSelection.between(at(a), at(b)),
    );
    if (!this.host.alone()) tr.scrollIntoView();
    this.host.move(tr);
  }
  private down(e: PointerEvent) {
    if (e.button !== 0) return;
    const at = this.at(e);
    if (!at) return;
    if (at.ref !== undefined) {
      e.preventDefault();
      if (at.ref) this.host.ref(at.from!, at.ref);
      return;
    }
    // A finger that goes down may be about to scroll, so only a tap counts.
    if (e.pointerType === 'touch') {
      const off = () => {
          removeEventListener('pointerup', up);
          removeEventListener('pointercancel', off);
        },
        up = (u: PointerEvent) => {
          off();
          if (
            u.pointerId !== e.pointerId ||
            !u.isPrimary ||
            Math.hypot(u.clientX - e.clientX, u.clientY - e.clientY) > 8 ||
            u.timeStamp - e.timeStamp > 600
          )
            return;
          this.active = true;
          this.goalX = null;
          this.select(at.pos, at.pos, at.node);
          this.host.view().focus();
          this.host.click(at.pos, at.node);
        };
      addEventListener('pointerup', up);
      addEventListener('pointercancel', off);
      return;
    }
    this.active = true;
    this.goalX = null;
    const v = this.host.view(),
      from = e.shiftKey ? v.state.selection.anchor : at.pos;
    if (e.detail === 3) {
      const $p = v.state.doc.resolve(at.pos);
      if ($p.parent.isTextblock) {
        this.select($p.start(), $p.end());
        v.focus();
        return;
      }
    }
    if (e.detail === 2) return;
    this.select(from, at.pos, at.node && !e.shiftKey);
    v.focus();
    const h = this.pdf.host;
    let far = false;
    const go = (m: PointerEvent) => {
      if (at.node && !e.shiftKey) {
        far ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) >= 4;
        return;
      }
      if (!far && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
      far = true;
      const to = this.at(m);
      if (to)
        this.select(from, to.node && to.pos >= from ? to.pos + (v.state.doc.nodeAt(to.pos)?.nodeSize ?? 0) : to.pos);
    };
    const up = (u: PointerEvent) => {
      removeEventListener('pointermove', go);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      h.style.userSelect = '';
      if (!far && u.type === 'pointerup' && e.detail < 2 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)
        this.host.click(at.pos, at.node);
    };
    addEventListener('pointermove', go);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }
  private double(e: MouseEvent) {
    const at = this.at(e);
    if (!at || at.ref !== undefined) return;
    const v = this.host.view(),
      n = at.node ? v.state.doc.nodeAt(at.pos) : null;
    if (n && !n.isText) return this.host.open(at.pos, n);
    const $p = v.state.doc.resolve(at.pos);
    if (!$p.parent.isTextblock) return;
    const t = $p.parent.textBetween(0, $p.parent.content.size, undefined, '\ufffc'),
      w = /[\p{L}\p{N}_'’]/u;
    let a = $p.parentOffset,
      b = a;
    while (a > 0 && w.test(t[a - 1])) a--;
    while (b < t.length && w.test(t[b])) b++;
    this.select($p.start() + a, $p.start() + b);
    v.focus();
  }
  /** Up, Down, Home and End follow the lines of the printed page, not those of the editor. */
  private key(e: KeyboardEvent) {
    const p = this.partAt(this.state.selection.head);
    if (
      !this.on ||
      !p?.map ||
      e.isComposing ||
      e.altKey ||
      !/^(ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(e.key)
    ) {
      if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) this.goalX = null;
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    const { head, anchor } = this.state.selection,
      s = p.map.caret(this.toOld(p, head));
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    let to = head;
    if (e.key === 'Home' || e.key === 'End') {
      const l = p.map.ends(s);
      if (l) to = this.toNew(p, e.key === 'Home' ? l.first : l.last);
    } else if (/^Page/.test(e.key)) {
      this.pdf.host.scrollBy({ top: (e.key === 'PageDown' ? 0.85 : -0.85) * this.pdf.host.clientHeight });
      return;
    } else {
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      this.goalX ??= s.x;
      const x = p.map.beside({ ...s, x: this.goalX }, dir);
      if (x) to = this.toNew(p, x.pos);
      else {
        const l = p.map.ends(s);
        if (l) to = Math.max(1, dir > 0 ? this.toNew(p, l.last) + 1 : this.toNew(p, l.first) - 1);
        this.goalX = null;
      }
    }
    this.select(e.shiftKey ? anchor : to, to);
  }

  // ---------- drawing ----------
  private pen = document.createElement('canvas').getContext('2d')!;
  private font(n: PMNode, size: number) {
    return `${has(n, 'em') ? 'italic ' : ''}${has(n, 'strong') ? 'bold ' : ''}${size}px ${FACE}`;
  }
  private width(l: Item[], size: number) {
    let w = 0;
    for (let i = 0; i < l.length;) {
      let j = i;
      while (j < l.length && l[j].n === l[i].n) j++;
      if (l[i].n.isText) {
        this.pen.font = this.font(l[i].n, 100);
        w +=
          (this.pen.measureText(
            l
              .slice(i, j)
              .map((x) => x.c)
              .join(''),
          ).width *
            size) /
          100;
      } else if (l[i].c === '\ufffc') w += size * (j - i);
      i = j;
    }
    return w;
  }
  private flows = new WeakMap<Gap, { map: PageMap; flow: Flow | null }>();
  private flow(p: Part, g: Gap): Flow | null {
    const was = this.flows.get(g);
    if (was?.map === p.map) return was!.flow;
    const flow = this.lay(p, g);
    this.flows.set(g, { map: p.map!, flow });
    return flow;
  }
  private lay(p: Part, g: Gap): Flow | null {
    const map = p.map!,
      at = map.caret(g.from);
    if (!at) return null;
    const z = g.to > g.from ? map.caret(g.to) : at,
      own = map.line(at),
      here = !!z && z.page === at.page && Math.abs(z.y - at.y) < 4 && z.x >= at.x,
      end = here ? z.x : map.line(at).x1;
    const col = map.column(at),
      size = at.size,
      lead = size * 1.2,
      left = own.x0 - col.x0 < size * 1.3 ? col.x0 : own.x0,
      right = Math.max(col.x1, own.x1) + 1.5;
    let x = at.x,
      y = at.y,
      more = 0;
    const next = (indent = 0) => {
        more++;
        x = left + indent;
        y += lead;
      },
      words: Item[][] = [];
    for (const q of g.fresh.slice(0, 4000)) {
      if (p.scope.final && q.del) continue;
      const w = words.at(-1),
        l = w?.at(-1);
      if (
        !w ||
        !l ||
        q.c === '\n' ||
        l.c === '\n' ||
        q.c === '\ufffc' ||
        HAN.test(q.c) ||
        HAN.test(l.c) ||
        (/\s/.test(l.c) && !/\s/.test(q.c))
      )
        words.push([q]);
      else w.push(q);
    }
    const starts = p.doc.resolve(Math.min(g.from, p.doc.content.size)).parentOffset === 0,
      fresh: Flow['fresh'] = [],
      rest: Flow['rest'] = [];
    for (const list of words) {
      if (y > col.bottom + 200) break;
      if (list[0].c === '\n') {
        fresh.push({ list, x, y, w: 0 });
        if (fresh.length === 1 && !starts && at.x <= own.x0 + 1)
          x = left + size; /* what follows already stood on a line of its own */
        else next(size);
        continue;
      }
      const w = this.width(list, size),
        solid = this.width(
          list.filter((q) => !/\s/.test(q.c)),
          size,
        );
      if (x + solid > right && x > left + 1) next();
      fresh.push({ list, x, y, w });
      x += w;
    }
    const last = { x, y };
    if (here || g.to === g.from)
      for (const [i, w] of map.words(at, end).entries()) {
        const wide = w.x1 - w.x0;
        if (more || fresh.length) {
          if (x + w.gap + wide > right && x > left + 1 && (w.gap || i)) next();
          else x += w.gap;
        } else x += w.gap;
        rest.push({ x0: w.x0, x1: w.x1, x, y });
        x += wide;
      }
    return {
      at,
      end,
      col: { ...col, x0: Math.min(col.x0, own.x0), x1: Math.max(right, own.x1) },
      more,
      lead,
      fresh,
      rest,
      last,
    };
  }
  /** Where something that was on the page before stands now. */
  private shift(e: Flow, s: { page: number; x: number; y: number }): [number, number] {
    if (s.page !== e.at.page) return [0, 0];
    if (Math.abs(s.y - e.at.y) < 4 && s.x >= e.end - 0.5 && s.x <= e.col.x1 + 2) {
      const w = e.rest.findLast((r) => r.x0 <= s.x + 0.5) ?? e.rest[0];
      return w ? [w.x - w.x0, w.y - e.at.y] : [e.last.x - e.end, e.last.y - e.at.y];
    }
    return s.y > e.at.y + 4 && s.y < e.col.bottom && s.x >= e.col.x0 - 2 && s.x <= e.col.x1 + 2
      ? [0, e.more * e.lead]
      : [0, 0];
  }
  draw() {
    cancelAnimationFrame(this.frame);
    for (const l of this.layers) l.remove();
    this.layers = [];
    const v = this.host.view(),
      sel = v.state.selection;
    if (!this.parts.length) return;
    let last = -1,
      lay: HTMLElement | null = null;
    const layer = (i: number) => {
      if (i === last && lay) return lay;
      last = i;
      const old = this.layers.find((x) => x.dataset.i === String(i));
      if (old) return (lay = old);
      lay = document.createElement('div');
      lay.className = 'pglay';
      lay.dataset.i = String(i);
      this.pdf.page(i)?.append(lay);
      this.layers.push(lay);
      return lay;
    };
    const put = (cls: string, page: number, x: number, y: number, w: number, h: number) => {
      const p = this.pdf.size(page),
        d = document.createElement('div');
      if (!p) return d;
      d.className = cls;
      d.style.cssText = `left:${(x / p.width) * 100}%;top:${(y / p.height) * 100}%;width:${(w / p.width) * 100}%;height:${(h / p.height) * 100}%`;
      layer(page).append(d);
      return d;
    };
    for (const p of this.parts)
      if (p.gap && p.map) this.paint(p, p.gap, (c, page, ...r) => put(c, page + p.page, ...r));
    if (!this.on) return;
    const node = sel instanceof NodeSelection;
    if (!sel.empty)
      for (const p of this.parts)
        if (p.map && p.from < sel.to && p.to > sel.from)
          for (const b of p.map.boxes(this.toOld(p, sel.from), this.toOld(p, sel.to)))
            put(node ? 'pgnode' : 'pgsel', b.page + p.page, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    const s = this.spot(sel.head);
    if (s && !node && v.hasFocus()) {
      const c = put('pgcaret', s.page, s.x, s.y - s.size * 0.78, 0, s.size * 1.05);
      c.style.width = '';
    }
    if (this.follow) {
      this.follow = false;
      if (s) this.show(s);
      else {
        const p = this.partAt(sel.head);
        if (p)
          void this.read(p).then(() => {
            const q = this.spot(this.state.selection.head);
            if (q) this.show(q);
          });
      }
    }
    this.under(s);
  }
  private show(s: Spot) {
    const p = this.pdf.page(s.page),
      z = this.pdf.size(s.page),
      h = this.pdf.host;
    if (!p || !z) return;
    const y = p.getBoundingClientRect().top - h.getBoundingClientRect().top + (s.y / z.height) * p.offsetHeight;
    if (y < 40 || y > h.clientHeight - 30) h.scrollBy({ top: y - h.clientHeight * 0.4 });
  }
  /** With the editor out of sight, its own cursor is kept under the one on the page, so that the list of an input method opens there. */
  private under(s: Spot | null) {
    const v = this.host.view(),
      box = v.dom.closest<HTMLElement>('.canvas');
    if (!box) return;
    // Once this view is left, setAlone puts the editor back.
    if (!this.host.alone() || !s) return;
    const p = this.pdf.page(s.page),
      z = this.pdf.size(s.page);
    if (!p || !z) return;
    const r = p.getBoundingClientRect(),
      k = r.width / z.width;
    try {
      const c = v.coordsAtPos(v.state.selection.head),
        m = new DOMMatrix(getComputedStyle(box).transform);
      box.style.transform = `translate(${m.e + r.left + s.x * k - c.left}px, ${m.f + r.top + s.y * k - c.bottom}px)`;
    } catch {
      /* no place on screen */
    }
  }
  /** Shows the newest change at once: struck letters get their line, new ones push the rest of their line aside. */
  private paint(
    p: Part,
    g: Gap,
    put: (cls: string, page: number, x: number, y: number, w: number, h: number) => HTMLElement,
  ) {
    const map = p.map!,
      final = p.scope.final;
    let run: [number, number] | null = null;
    const out: [number, number][] = [];
    for (const q of g.struck)
      if (run && q === run[1] && q !== g.from) run[1]++;
      else out.push((run = [q, q + 1]));
    const e = this.flow(p, g);
    if (g.to > g.from)
      for (const b of map.boxes(g.from, g.to))
        if (!e || b.page !== e.at.page || e.at.y < b.y0 || e.at.y > b.y1) {
          const [dx, dy] = e ? this.shift(e, { page: b.page, x: b.x0, y: b.y1 - 3 }) : [0, 0];
          put('pgcover', b.page, b.x0 - 0.5 + dx, b.y0 + dy, b.x1 - b.x0 + 1, b.y1 - b.y0);
        }
    if (e && (e.fresh.length || g.to > g.from)) {
      const src = this.pdf.canvas(e.at.page + p.page),
        z = this.pdf.size(e.at.page + p.page),
        size = e.at.size;
      if (src && z) {
        // The column from this line on is drawn anew: the start of the line, the new letters, the rest, and what stands below, moved down when there are more lines.
        const k = src.width / z.width,
          X = (x: number) => Math.round(x * k),
          top = X(e.at.y - size * 0.84),
          high = X(size * 1.16),
          x0 = Math.max(0, X(e.col.x0 - 2)),
          x1 = Math.min(src.width, X(e.col.x1 + 2)),
          under = top + high,
          low = Math.max(under, Math.min(src.height, X(e.col.bottom))),
          down = X(e.more * e.lead);
        const c = document.createElement('canvas');
        c.width = Math.max(1, x1 - x0);
        c.height = e.more ? low - top : high;
        const t = c.getContext('2d')!;
        t.fillStyle = '#fff';
        t.fillRect(0, 0, c.width, c.height);
        const copy = (a: number, b: number, y: number, h: number, to: number, ty: number) => {
          if (b > a && h > 0) t.drawImage(src, a, y, b - a, h, to - x0, ty - top, b - a, h);
        };
        copy(x0, X(e.at.x), top, high, x0, top);
        if (e.more) copy(x0, x1, under, low - under, x0, under + down);
        for (const w of e.rest) copy(X(w.x0) - 1, X(w.x1) + 1, top, high, X(w.x) - 1, top + X(w.y) - X(e.at.y));
        for (const f of e.fresh) {
          let x = f.x * k - x0;
          const base = f.y * k - top;
          if (f.list[0].c === '\n') continue;
          for (let i = 0; i < f.list.length;) {
            const a = f.list[i];
            let j = i;
            while (j < f.list.length && f.list[j].n === a.n) j++;
            const part = f.list.slice(i, j),
              w = this.width(part, size) * k;
            i = j;
            t.fillStyle = final ? '#000' : a.del ? '#f00' : a.ins ? '#00f' : '#000';
            if (a.n.isText) {
              t.font = this.font(a.n, size * k);
              t.fillText(part.map((q) => q.c).join(''), x, base);
            } else {
              t.globalAlpha = 0.25;
              t.fillRect(x + 1, base - size * 0.6 * k, w - 2, size * 0.6 * k);
              t.globalAlpha = 1;
            }
            if (!final && (a.ins || a.del))
              t.fillRect(x, base + (a.del ? -0.25 : 0.12) * size * k, w, Math.max(1, 0.4 * k));
            x += w;
          }
        }
        put('pgecho', e.at.page, x0 / k, top / k, c.width / k, c.height / k).append(c);
      }
    }
    for (const [a, b] of out)
      for (const q of map.boxes(a, b)) {
        const [dx, dy] = e ? this.shift(e, { page: q.page, x: q.x0, y: q.y1 - 0.27 * 10 }) : [0, 0];
        put(final ? 'pgcover' : 'pgstrike', q.page, q.x0 + dx, q.y0 + dy, q.x1 - q.x0, q.y1 - q.y0);
      }
  }
  /** For tests. */
  probe(pos = this.state.selection.head) {
    const p = this.partAt(pos) ?? this.parts[0];
    return {
      known: p?.map?.known ?? 0,
      map: p?.map ?? null,
      gap: p?.gap ?? null,
      from: p?.from ?? 0,
      page: p?.page ?? 0,
      parts: this.parts,
      spot: (x: number) => this.spot(x),
      full: () => (p ? this.read(p) : Promise.resolve()),
      fold,
    };
  }
}
