/** Which character of the paper each letter on the finished LaTeX page is. LaTeX itself does not say, so the printed letters are lined up with the text. */
import type { Node as PMNode } from 'prosemirror-model';
import { isBook } from '../model/layout';

type M6 = [number, number, number, number, number, number];
/** Points, from the top left corner of the page; `y` is the line the letters stand on. */
export interface Glyph {
  c: string;
  page: number;
  x0: number;
  x1: number;
  y: number;
  size: number;
}
export interface Picture {
  page: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Letters that come before it. */ at: number;
  pos: number;
}
export interface PageInk {
  glyphs: Glyph[];
  pictures: Picture[];
  width: number;
  height: number;
}
export interface Ops {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

const mul = (a: M6, b: M6): M6 => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
/** Reads the letters with their exact places from the drawing commands of a page. Letters inside pictures are left out. */
export function readInk(ops: Ops, OPS: Record<string, number>, page: number, width: number, height: number): PageInk {
  const glyphs: Glyph[] = [],
    pictures: Picture[] = [];
  let ctm: M6 = [1, 0, 0, 1, 0, 0],
    tm: M6 = ctm,
    line: M6 = ctm,
    size = 0,
    space = 0,
    word = 0,
    wide = 1,
    rise = 0,
    lead = 0,
    form = 0;
  const stack: [M6, number, number, number, number, number, number][] = [];
  const box = (m: M6, b: number[]) => {
    const xs = [b[0], b[2]].flatMap((x) => [b[1], b[3]].map((y) => m[0] * x + m[2] * y + m[4])),
      ys = [b[0], b[2]].flatMap((x) => [b[1], b[3]].map((y) => height - (m[1] * x + m[3] * y + m[5])));
    pictures.push({
      page,
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
      at: glyphs.length,
      pos: -1,
    });
  };
  const move = (x: number, y: number) => {
    line = mul(line, [1, 0, 0, 1, x, y]);
    tm = line;
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const f = ops.fnArray[i],
      a = ops.argsArray[i] as never[] & unknown[];
    if (f === OPS.save) stack.push([ctm, size, space, word, wide, rise, lead]);
    else if (f === OPS.restore) {
      const s = stack.pop();
      if (s) [ctm, size, space, word, wide, rise, lead] = s;
    } else if (f === OPS.transform) ctm = mul(ctm, [...a] as unknown as M6);
    else if (f === OPS.paintFormXObjectBegin) {
      stack.push([ctm, size, space, word, wide, rise, lead]);
      if (a[0]) ctm = mul(ctm, [...(a[0] as number[])] as unknown as M6);
      if (!form++ && a[1]) box(ctm, [...(a[1] as number[])]);
    } else if (f === OPS.paintFormXObjectEnd) {
      form--;
      const s = stack.pop();
      if (s) [ctm, size, space, word, wide, rise, lead] = s;
    } else if (form) continue;
    else if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject)
      box(ctm, [0, 0, 1, 1]);
    else if (f === OPS.beginText) tm = line = [1, 0, 0, 1, 0, 0];
    else if (f === OPS.setFont) size = a[1] as number;
    else if (f === OPS.setCharSpacing) space = a[0] as number;
    else if (f === OPS.setWordSpacing) word = a[0] as number;
    else if (f === OPS.setHScale) wide = (a[0] as number) / 100;
    else if (f === OPS.setTextRise) rise = a[0] as number;
    else if (f === OPS.setLeading) lead = a[0] as number;
    else if (f === OPS.moveText) move(a[0] as number, a[1] as number);
    else if (f === OPS.setLeadingMoveText) {
      lead = -(a[1] as number);
      move(a[0] as number, a[1] as number);
    } else if (f === OPS.nextLine) move(0, -lead);
    else if (f === OPS.setTextMatrix)
      tm = line = [...((typeof a[0] === 'number' ? a : a[0]) as unknown as number[])] as M6;
    else if (f === OPS.showText) {
      for (const g of a[0] as (number | { unicode: string; width: number; isSpace: boolean })[]) {
        if (typeof g === 'number') {
          tm = mul(tm, [1, 0, 0, 1, (-g * size * wide) / 1000, 0]);
          continue;
        }
        const w = ((g.width * size) / 1000 + space + (g.isSpace ? word : 0)) * wide,
          m = mul(ctm, tm),
          w0 = (g.width * size * wide) / 1000;
        const twin = glyphs.at(-1);
        if (twin && twin.c === g.unicode && w0 && g.unicode > '\u2e7f' && Math.abs(twin.x0 - m[4]) < w0 * m[0] * 0.2) {
          /* bold Chinese is the same character printed a few times over */
        } else if (Math.abs(m[1]) < 1e-3 && m[0] > 0 && g.unicode)
          glyphs.push({
            c: g.unicode,
            page,
            x0: m[4],
            x1: m[4] + w0 * m[0],
            y: height - (m[5] + rise * m[3]),
            size: size * Math.abs(m[3]),
          });
        tm = mul(tm, [1, 0, 0, 1, w, 0]);
      }
    }
  }
  return { glyphs, pictures, width, height };
}

/** One form for the many ways a character can be typed and printed. Spaces vanish. */
const FOLD: Record<string, string> = {
  '“': '"',
  '”': '"',
  '„': '"',
  '″': '"',
  '‘': "'",
  '’': "'",
  '`': "'",
  '´': "'",
  '–': '-',
  '—': '-',
  '−': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u00ad': '',
  '\u200b': '',
  '·': '.',
  '∙': '.',
};
const cache = new Map<string, string>();
export function fold(c: string): string {
  let r = cache.get(c);
  if (r !== undefined) return r;
  r = [...c.normalize('NFKC').toLowerCase()].map((x) => (/\s/.test(x) ? '' : x in FOLD ? FOLD[x] : x)).join('');
  cache.set(c, r);
  return r;
}

interface Atom {
  d: number;
  pos: number;
  end: number;
  label: string;
}
/** A top-level part of the paper: a paragraph, a table, an equation. */
interface Unit {
  pos: number;
  end: number;
  d0: number;
  d1: number;
  atoms: Atom[];
  type: string;
  label: string;
}
export interface Scope {
  /** Lines above this belong to the page header. */ top?: number;
  /** Deleted text is not printed. */ final: boolean;
  /** Printed number of an equation. */ label?: (id: string) => string;
}

function spell(doc: PMNode, s: Scope): { text: string; at: Int32Array; units: Unit[] } {
  const units: Unit[] = [],
    out: string[] = [],
    at: number[] = [];
  doc.forEach((n, o) => {
    const u: Unit = {
      pos: o,
      end: o + n.nodeSize,
      d0: at.length,
      d1: 0,
      atoms: [],
      type: n.type.name,
      label: n.type.name === 'equation' && n.attrs.numbered ? (s.label?.(n.attrs.id) ?? '') : '',
    };
    n.descendants((x, p) => {
      const pos = o + 1 + p;
      if (s.final && (x.marks.some((m) => m.type.name === 'del') || (x.attrs.tc?.kind === 'del' && !x.isTextblock)))
        return false;
      if (x.isText) {
        const t = x.text!;
        for (let i = 0; i < t.length; i++) {
          const f = fold(t[i]);
          for (const c of f) {
            out.push(c[0]);
            at.push(pos + i);
          }
        }
        return false;
      }
      if (x.isInline) {
        if (x.type.name !== 'hard_break' && x.type.name !== 'index_mark')
          u.atoms.push({ d: at.length, pos, end: pos + x.nodeSize, label: '' });
        return false;
      }
      return true;
    });
    u.d1 = at.length;
    units.push(u);
  });
  return { text: out.join(''), at: Int32Array.from(at), units };
}

/** A letter with its place in the paper. Several per printed letter for ligatures. `atom` is an equation, a citation and the like, taken as a whole. */
export interface Cell {
  page: number;
  x0: number;
  x1: number;
  y: number;
  size: number;
  pos: number;
  end: number;
  atom: boolean;
}
export interface Spot {
  page: number;
  x: number;
  y: number;
  size: number;
}
export interface Box {
  page: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const K = 10,
  HAN = /[\u2e80-\u9fff\uff00-\uffef]/;
export class PageMap {
  /** In the order of the paper. */ cells: Cell[] = [];
  pictures: Picture[] = [];
  private pages = new Map<number, Cell[]>();
  /** Letters of a book that are not in its text: lists of references, running heads, contents. */
  private loose: { page: number; x0: number; x1: number; y: number; size: number; ref: number }[] = [];
  private ink = new Map<number, Glyph[]>();
  /** Share of the printed letters whose place is known. */ known = 0;
  private size: [number, number] = [612, 792];
  constructor(
    readonly doc: PMNode,
    inks: PageInk[],
    scope: Scope,
  ) {
    if (inks[0]) this.size = [inks[0].width, inks[0].height];
    const { text: D, at, units } = spell(doc, scope),
      G: string[] = [],
      src: number[] = [],
      part: number[] = [],
      all: Glyph[] = [];
    for (const k of inks) {
      for (const p of k.pictures) this.pictures.push({ ...p, at: p.at + all.length });
      if (k.glyphs.length) this.ink.set(k.glyphs[0].page, k.glyphs);
      all.push(...k.glyphs);
    }
    all.forEach((g, i) => {
      const f = [...fold(g.c)];
      f.forEach((c, j) => {
        G.push(c[0]);
        src.push(i);
        part.push(j / f.length);
      });
    });
    const S = G.join(''),
      gd = new Int32Array(S.length).fill(-1),
      dg = new Int32Array(D.length).fill(-1);
    const put = (d: number, g: number) => {
      if (gd[g] < 0 && dg[d] < 0) {
        gd[g] = d;
        dg[d] = g;
      }
    };
    // Ten letters that occur once on the pages and once in the paper belong together.
    const seen = new Map<string, number>();
    for (let g = 0; g + K <= S.length; g++) {
      const k = S.slice(g, g + K);
      seen.set(k, seen.has(k) ? -1 : g);
    }
    const hits = new Map<number, number>();
    for (let d = 0; d + K <= D.length; d++) {
      const g = seen.get(D.slice(d, d + K));
      if (g !== undefined && g >= 0) hits.set(g, hits.has(g) ? -1 : d);
    }
    const anchor = new Int32Array(D.length).fill(-1);
    for (const [g, d] of hits) if (d >= 0) anchor[d] = g;
    /** Goes on letter by letter from a known pair; steps over what only one side has, such as equations and hyphens at line ends. */
    const walk = (d: number, g: number, dir: 1 | -1, dEnd: number, gEnd: number) => {
      const left = (a: number, e: number) => (e - a) * dir,
        ok = (d: number, g: number) => {
          const n = Math.min(5, left(d, dEnd));
          if (n < 1 || left(g, gEnd) < n) return false;
          for (let i = 0; i < n; i++) if (D[d + i * dir] !== S[g + i * dir] || gd[g + i * dir] >= 0) return false;
          return true;
        };
      while (left(d, dEnd) > 0 && left(g, gEnd) > 0) {
        if (D[d] === S[g] && gd[g] < 0 && dg[d] < 0) {
          put(d, g);
          d += dir;
          g += dir;
          continue;
        }
        let best: [number, number] | null = null;
        for (let t = 1; t <= 160 && !best; t++)
          for (let x = 0; x <= Math.min(t, 12); x++)
            if (ok(d + x * dir, g + (t - x) * dir)) {
              best = [d + x * dir, g + (t - x) * dir];
              break;
            }
        if (!best) return;
        [d, g] = best;
      }
    };
    const span: ([number, number] | null)[] = units.map((u) => {
      const run: [number, number][] = [];
      for (let d = u.d0; d < u.d1; d++) if (anchor[d] >= 0) run.push([d, anchor[d]]);
      if (!run.length) return null;
      // The longest rising row of pairs; strays are dropped.
      const tail: number[] = [],
        prev: number[] = [];
      run.forEach(([, g], i) => {
        let a = 0,
          b = tail.length;
        while (a < b) {
          const m = (a + b) >> 1;
          if (run[tail[m]][1] < g) a = m + 1;
          else b = m;
        }
        prev[i] = a ? tail[a - 1] : -1;
        tail[a] = i;
      });
      const chain: [number, number][] = [];
      for (let i = tail.at(-1)!; i >= 0; i = prev[i]) chain.push(run[i]);
      chain.reverse();
      for (const [d, g] of chain) for (let i = 0; i < K; i++) if (d + i < u.d1) put(d + i, g + i);
      let last = -1;
      for (const [d, g] of chain) {
        if (last >= 0 && d > last + 1) {
          let a = last;
          while (a + 1 < u.d1 && dg[a + 1] === dg[a] + 1) a++;
          if (a < d - 1 && dg[a] < g) {
            walk(a + 1, dg[a] + 1, 1, d, g);
            if (dg[d - 1] < 0) walk(d - 1, g - 1, -1, a, dg[a]);
          }
        }
        last = d + K - 1;
      }
      walk(chain[0][0] - 1, chain[0][1] - 1, -1, u.d0 - 1, -1);
      let e = Math.min(u.d1, chain.at(-1)![0] + K) - 1;
      while (e >= 0 && dg[e] < 0) e--;
      walk(e + 1, dg[e] + 1, 1, u.d1, S.length);
      return [chain[0][1], dg[e]];
    });
    // Short parts, or text that occurs twice: the first free place between their neighbours.
    units.forEach((u, i) => {
      if (span[i] || u.d1 === u.d0) return;
      let lo = 0,
        hi = S.length;
      for (let k = i - 1; k >= 0; k--)
        if (span[k]) {
          lo = span[k]![1] + 1;
          break;
        }
      for (let k = i + 1; k < units.length; k++)
        if (span[k]) {
          hi = span[k]![0];
          break;
        }
      const w = D.slice(u.d0, Math.min(u.d1, u.d0 + 24));
      if (w.length < 2) return;
      for (const [a, b] of [
        [lo, hi],
        [0, S.length],
      ]) {
        if (a >= b || (b - a === S.length && w.length < 6)) continue;
        for (let g = S.indexOf(w, a); g >= 0 && g + w.length <= b; g = S.indexOf(w, g + 1)) {
          if (gd[g] >= 0 || gd[g + w.length - 1] >= 0) continue;
          for (let j = 0; j < w.length; j++) put(u.d0 + j, g + j);
          walk(u.d0 + w.length, g + w.length, 1, u.d1, S.length);
          span[i] = [g, g + w.length - 1];
          return;
        }
      }
    });
    // Single words between equations, such as "and", and letters the PDF names differently.
    for (const u of units)
      for (let d = u.d0; d < u.d1;) {
        if (dg[d] >= 0) {
          d++;
          continue;
        }
        let e = d;
        while (e < u.d1 && dg[e] < 0) e++;
        const lo = d > u.d0 ? dg[d - 1] : -1,
          hi = e < u.d1 ? dg[e] : -1;
        let g = lo + 1;
        const top = hi >= 0 ? hi : lo >= 0 ? Math.min(S.length, lo + 200) : 0;
        if (lo < 0 || top - g < e - d || top - g > 600) {
          d = e;
          continue;
        }
        const cuts = u.atoms.filter((x) => x.d >= d && x.d <= e).map((x) => x.d);
        if (!cuts.length && hi >= 0 && top - g === e - d) for (let i = d; i < e; i++) put(i, g + i - d);
        else
          for (const [i, a] of [d, ...cuts].entries()) {
            const b = cuts[i] ?? e;
            if (b <= a) continue;
            const w = D.slice(a, b),
              k = S.indexOf(w, g);
            if (k < 0 || k + w.length > top) continue;
            let free = true;
            for (let j = 0; j < w.length; j++) free &&= gd[k + j] < 0;
            if (!free) continue;
            for (let j = 0; j < w.length; j++) put(a + j, k + j);
            g = k + w.length;
          }
        d = e;
      }
    const unitOf = (d: number) => {
      let a = 0,
        b = units.length - 1;
      while (a < b) {
        const m = (a + b + 1) >> 1;
        if (units[m].d0 <= d) a = m;
        else b = m - 1;
      }
      while (a > 0 && units[a].d0 === units[a].d1) a--;
      return a;
    };
    const cell = (g: number, pos: number, end: number, atom: boolean) => {
      const x = all[src[g]],
        n = part[g + 1] > part[g] && src[g + 1] === src[g] ? part[g + 1] : 1,
        w = x.x1 - x.x0;
      this.cells.push({ page: x.page, x0: x.x0 + w * part[g], x1: x.x0 + w * n, y: x.y, size: x.size, pos, end, atom });
    };
    for (let g = 0; g < S.length; g++) if (gd[g] >= 0) cell(g, at[gd[g]], at[gd[g]] + 1, false);
    // What is left between known letters are equations, citations and other things that are one piece in the paper.
    const inText = (g: number) => all[src[g]].y > (scope.top ?? 44) && all[src[g]].y < (inks[0]?.height ?? 792) - 30;
    for (let g = 0; g < S.length;) {
      if (gd[g] >= 0) {
        g++;
        continue;
      }
      let e = g;
      while (e < S.length && gd[e] < 0) e++;
      const a = g > 0 ? gd[g - 1] : -1,
        b = e < S.length ? gd[e] : -1,
        ua = a >= 0 ? unitOf(a) : -1,
        ub = b >= 0 ? unitOf(b) : -1;
      let same: Atom | undefined;
      if (a >= 0 && ua === ub && b > a) {
        same = units[ua].atoms.find((x) => x.d > a && x.d <= b);
        if (same) for (let k = g; k < e; k++) if (inText(k)) cell(k, same.pos, same.end, true);
      } else {
        const tail = ua >= 0 ? units[ua].atoms.find((x) => x.d > a) : undefined,
          head = ub >= 0 ? units[ub].atoms.findLast((x) => x.d <= b) : undefined;
        const lone: Unit[] = [];
        if (ua >= 0)
          for (let k = ua + 1; k < units.length && units[k].d0 === units[k].d1; k++)
            if (/^(equation|raw_block)$/.test(units[k].type)) lone.push(units[k]);
        if (!lone.length && ub >= 0)
          for (let k = ub - 1; k >= 0 && units[k].d0 === units[k].d1; k--)
            if (/^(equation|raw_block)$/.test(units[k].type)) lone.unshift(units[k]);
        let j = 0;
        for (let k = g; k < e; k++) {
          if (!inText(k)) continue;
          const y = all[src[k]].y;
          if (
            tail &&
            Math.abs(y - all[src[g - 1]].y) < 5 &&
            all[src[k]].page === all[src[g - 1]].page &&
            all[src[k]].x0 > all[src[g - 1]].x0
          )
            cell(k, tail.pos, tail.end, true);
          else if (
            head &&
            Math.abs(y - all[src[e]].y) < 5 &&
            all[src[k]].page === all[src[e]].page &&
            all[src[k]].x0 < all[src[e]].x0
          )
            cell(k, head.pos, head.end, true);
          else if (lone[j]) {
            cell(k, lone[j].pos, lone[j].end, true);
            const l = lone[j].label.replace(/[()]/g, '');
            if (l && j < lone.length - 1 && S.slice(Math.max(g, k - l.length - 1), k + 1) === `(${l})`) j++;
          }
        }
      }
      g = e;
    }
    if (isBook(doc)) {
      const known = new Set(this.cells.map((c) => `${c.page} ${c.y} ${c.x0}`));
      let ref = 0;
      for (let g = 0; g < S.length; g++) {
        const x = all[src[g]],
          before = g ? all[src[g - 1]] : undefined;
        if (gd[g] >= 0) {
          ref = 0;
          continue;
        }
        if (known.has(`${x.page} ${x.y} ${x.x0}`)) continue;
        // "[3]" at the start of a line begins the third work of the list.
        if (!before || before.page !== x.page || Math.abs(before.y - x.y) > 4) {
          const m = /^\[(\d+)\]/.exec(S.slice(g, g + 6));
          if (m) ref = Number(m[1]);
        }
        this.loose.push({ page: x.page, x0: x.x0, x1: x.x1, y: x.y, size: x.size, ref });
      }
    }
    // A picture belongs to the caption that is printed next.
    for (const p of this.pictures) {
      let g = src.findIndex((s) => s >= p.at);
      while (g >= 0 && g < S.length && gd[g] < 0) g++;
      if (g >= 0 && g < S.length) {
        const u = units[unitOf(gd[g])];
        if (u.type === 'figure') p.pos = u.pos;
      }
    }
    this.cells.sort(
      (a, b) => a.pos - b.pos || a.page - b.page || (Math.abs(a.y - b.y) > 5 && !a.atom ? a.y - b.y : a.x0 - b.x0),
    );
    this.known = S.length ? this.cells.length / S.length : 0;
    for (const c of this.cells) {
      const l = this.pages.get(c.page);
      if (l) l.push(c);
      else this.pages.set(c.page, [c]);
    }
  }
  /** The first letter at or after a place. */
  private from(pos: number): number {
    let a = 0,
      b = this.cells.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.cells[m].pos < pos) a = m + 1;
      else b = m;
    }
    return a;
  }
  /** Where the cursor stands on the page. */
  caret(pos: number): Spot | null {
    const i = this.from(pos),
      R = this.cells[i];
    let k = i - 1;
    while (k >= 0 && this.cells[k].end > pos) k--;
    let L: Cell | undefined = this.cells[k];
    if (L?.atom)
      for (let j = k; j >= 0 && this.cells[j].pos === L.pos; j--)
        if (this.cells[j].x1 > L.x1 && Math.abs(this.cells[j].y - L.y) < 9) L = this.cells[j];
    const lf = (c: Cell): Spot => ({ page: c.page, x: c.x0, y: c.y, size: c.size }),
      rt = (c: Cell, n = 0): Spot => ({ page: c.page, x: c.x1 + n * 0.25 * c.size, y: c.y, size: c.size });
    if (L && L.end === pos) return rt(L);
    if (R && R.pos === pos) return lf(R);
    if (!L) return R && R.pos - pos < 4 ? lf(R) : null;
    if (!R) return pos - L.end < 40 ? rt(L, Math.min(3, pos - L.end)) : null;
    // Between two words, or at a line end.
    const same = this.doc.resolve(Math.min(pos, this.doc.content.size)).sameParent(this.doc.resolve(L.pos));
    if (!same) return R.pos - pos < 3 ? lf(R) : pos - L.end < 40 ? { ...rt(L), x: L.x0, y: L.y + L.size * 1.2 } : null;
    return pos - L.end < 40 ? rt(L, pos - L.end) : null;
  }
  /** The place in the paper under the pointer. */
  hit(page: number, x: number, y: number): { pos: number; node: boolean; ref?: number } | null {
    const p = this.pictures.find(
      (p) => p.page === page && p.pos >= 0 && x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1,
    );
    if (p) return { pos: p.pos, node: true };
    let best: Cell | null = null,
      d = 1e9;
    for (const c of this.pages.get(page) ?? []) {
      const q = Math.max(c.y - c.size * 0.75 - y, y - c.y - c.size * 0.25, 0) * 4 + Math.max(c.x0 - x, x - c.x1, 0);
      if (q < d) {
        d = q;
        best = c;
      }
    }
    // On a line that is not in the text of the book: the work of the list it belongs to, if any.
    for (const c of this.loose)
      if (c.page === page && y > c.y - c.size && y < c.y + c.size * 0.35 && x > c.x0 - 12 && x < c.x1 + 12) {
        const away = best ? Math.max(best.y - best.size * 0.75 - y, y - best.y - best.size * 0.25, 0) : 9;
        if (away > 0) return { pos: best?.pos ?? 0, node: false, ref: c.ref };
      }
    if (!best || d > 400) return null;
    if (best.atom)
      return x < best.x0 - 3
        ? { pos: best.pos, node: false }
        : x > best.x1 + 3
          ? { pos: best.end, node: false }
          : { pos: best.pos, node: true };
    return { pos: x > (best.x0 + best.x1) / 2 ? best.end : best.pos, node: false };
  }
  /** The marked area of a selection, one box for each line. */
  boxes(from: number, to: number): Box[] {
    const out: Box[] = [];
    let y = 0;
    for (let i = this.from(from); i < this.cells.length && this.cells[i].pos < to; i++) {
      const c = this.cells[i],
        l = out.at(-1),
        top = c.y - c.size * 0.78,
        low = c.y + c.size * 0.27;
      if (
        l &&
        l.page === c.page &&
        (Math.abs(c.y - y) < 4 || (c.atom && c.y > l.y0 - 9 && c.y < l.y1 + 9)) &&
        c.x0 - l.x1 < 60 &&
        c.x1 > l.x0 - 60
      ) {
        l.x0 = Math.min(l.x0, c.x0);
        l.x1 = Math.max(l.x1, c.x1);
        l.y0 = Math.min(l.y0, top);
        l.y1 = Math.max(l.y1, low);
        if (c.atom) y = l.y1 - c.size * 0.27;
      } else {
        out.push({ page: c.page, x0: c.x0, x1: c.x1, y0: top, y1: low });
      }
      if (!c.atom || out.at(-1) !== l) y = c.y;
    }
    for (const p of this.pictures) if (p.pos >= from && p.pos < to) out.push(p);
    return out;
  }
  /** Where the line of a place starts and ends, among all printed letters. */
  line(s: Spot): { x0: number; x1: number } {
    const l = (this.ink.get(s.page) ?? []).filter((g) => Math.abs(g.y - s.y) < 4).sort((a, b) => a.x0 - b.x0);
    let x0 = s.x,
      x1 = s.x;
    for (const g of l) if (g.x0 >= s.x - 1 && g.x0 - x1 < 11) x1 = Math.max(x1, g.x1);
    for (const g of l.reverse()) if (g.x1 <= s.x + 1 && x0 - g.x1 < 11) x0 = Math.min(x0, g.x0);
    return { x0, x1 };
  }
  /** The words of a line from a place on, each with the gap before it. */
  words(s: Spot, from: number): { gap: number; x0: number; x1: number }[] {
    const { x1 } = this.line({ ...s, x: from }),
      out: { gap: number; x0: number; x1: number }[] = [];
    let end = from;
    for (const g of (this.ink.get(s.page) ?? [])
      .filter((g) => Math.abs(g.y - s.y) < 4 && g.x0 >= from - 0.5 && g.x1 <= x1 + 0.5)
      .sort((a, b) => a.x0 - b.x0)) {
      const l = out.at(-1);
      if (l && g.x0 - end < 1.2 && !HAN.test(g.c)) l.x1 = Math.max(l.x1, g.x1);
      else out.push({ gap: Math.max(0, g.x0 - end), x0: g.x0, x1: g.x1 });
      end = Math.max(end, g.x1);
    }
    return out;
  }
  /** The column that a line stands in, from the other lines of the same size, and where its text ends above the footnotes. */
  column(s: Spot): { x0: number; x1: number; bottom: number } {
    const own = this.line(s),
      rows = new Map<number, Glyph[]>();
    for (const g of this.ink.get(s.page) ?? [])
      if (Math.abs(g.size - s.size) < 0.6) {
        const k = Math.round(g.y);
        const r = rows.get(k);
        if (r) r.push(g);
        else rows.set(k, [g]);
      }
    let { x0, x1 } = own,
      wide = 0;
    for (const r of rows.values()) {
      r.sort((a, b) => a.x0 - b.x0);
      let a = r[0].x0,
        b = r[0].x1;
      const take = () => {
        if (a < own.x1 + 1 && b > own.x0 - s.size * 1.3 && Math.abs(r[0].y - s.y) > 4) {
          wide++;
          x0 = Math.min(x0, a);
          x1 = Math.max(x1, b);
        }
      };
      for (const g of r) {
        if (g.x0 - b > 11) {
          take();
          a = g.x0;
          b = g.x1;
        } else b = Math.max(b, g.x1);
      }
      take();
    }
    const [w, h] = this.size;
    if (wide < 3) x1 = Math.max(x1, own.x0 < w / 2 - 20 && own.x1 < w / 2 ? w / 2 - 6 : w - 49);
    const low = (this.ink.get(s.page) ?? [])
      .filter((g) => g.x1 > x0 && g.x0 < x1 && g.y > s.y + 4)
      .sort((a, b) => b.y - a.y);
    let bottom = h - 42;
    for (const g of low) {
      if (g.size > s.size - 1) break;
      bottom = Math.min(bottom, g.y - g.size * 1.4);
    }
    return { x0, x1, bottom: Math.max(bottom, s.y + s.size * 0.4) };
  }
  ends(s: Spot): { first: number; last: number } | null {
    const { x0, x1 } = this.line(s),
      l = (this.pages.get(s.page) ?? []).filter((c) => Math.abs(c.y - s.y) < 4 && c.x0 >= x0 - 1 && c.x1 <= x1 + 1);
    return l.length ? { first: Math.min(...l.map((c) => c.pos)), last: Math.max(...l.map((c) => c.end)) } : null;
  }
  /** The same place across the line above or below, or null at the end of a column. */
  beside(s: Spot, dir: 1 | -1): { pos: number; node: boolean } | null {
    let y = 1e9;
    const near = (this.pages.get(s.page) ?? []).filter(
      (c) => (c.y - s.y) * dir > 4 && (c.y - s.y) * dir < 260 && c.x0 < s.x + 40 && c.x1 > s.x - 60,
    );
    for (const c of near) y = Math.min(y, (c.y - s.y) * dir);
    if (y > 1e8) return null;
    return this.hit(s.page, s.x, s.y + dir * y - 2);
  }
}
