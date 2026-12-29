/**
 * Very large SVG drawings → much smaller SVG drawings that print the same. Vector in, vector out.
 * Pure: no DOM and no packages, so it runs in Node, in a worker and in the page alike.
 *
 * Everything is measured on paper. `shift` is the furthest any edge or line may move, in inches, when the
 * drawing is printed `width` inches wide. By default that is half a dot of a 600 dpi print at full page width.
 *
 * 1. Lines   In a step narrower than the limit only the first, lowest, highest and last points stay, so a curve
 *            keeps every peak and the full band of its ripple. Points on a straight line go.
 * 2. Hidden  Shapes that lie wholly under others go, when less than 1/512 of their colour could show through.
 * 3. Meshes  Cells that tile a surface: equal colours become one outline, and each edge is drawn once.
 * 4. Joining Shapes of one style become one path. A shape changes place in the order only past shapes it does not
 *            touch, and see-through shapes are never joined where they overlap, since that would lighten them.
 * 5. Writing Whole numbers on a fine grid, without editor data and unused definitions.
 *
 * What it does not understand is kept as it is. Text stays text.
 */
export type ShrinkOptions = {
  /** Printed width in inches. */ width?: number;
  /** Furthest move on paper, in inches. */ shift?: number;
};
export type ShrinkReport = {
  before: number;
  after: number;
  /** Drawn parts before and after. */ parts: number;
  partsAfter: number;
  points: number;
  pointsAfter: number;
  hidden: number;
  joined: number;
  meshCells: number;
  kept: number;
  images: number;
  notes: string[];
};
type M = [number, number, number, number, number, number];
type Style = { id: number; p: Record<string, string>; kids: Map<string, Own>; painted?: Paint };
type Own = { st: Style; own: Record<string, string> };
type Paint = {
  fill: string;
  fo: number;
  rule: string;
  stroke: string;
  so: number;
  sw: number;
  cap: string;
  join: string;
  ml: number;
  dash: number[];
  off: number;
  sr: string;
  ok: boolean;
  hidden: boolean;
  key: string;
};
type Clip = {
  key: string;
  list: { url: string; m: M }[];
  /** Its box in the drawing when the clip is a plain upright rectangle. */ box: Box | null;
};
type Box = [number, number, number, number];
/** Points lie in one shared store. */
type Geo = {
  id: number;
  op: number;
  ops: number;
  pt: number;
  pts: number;
  subs: number;
  curved: boolean;
  closed: boolean;
  circle: [number, number, number] | null;
  shared: boolean;
};
type Leaf =
  | { k: 0; g: Geo; m: M; p: Paint; clip: Clip; box: Box; op: number; pad: number }
  | { k: 1; text: string; xy: string; st: Style; m: M; clip: Clip; box: Box | null }
  | { k: 2; xml: string; box: Box | null };
type Shape = Extract<Leaf, { k: 0 }>;

export class CannotShrink extends Error {}
const INHERIT: Record<string, string> = {
  fill: '#000',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  stroke: 'none',
  'stroke-width': '1',
  'stroke-opacity': '1',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'stroke-dasharray': 'none',
  'stroke-dashoffset': '0',
  color: '#000',
  visibility: 'visible',
  'shape-rendering': 'auto',
  'image-rendering': 'auto',
  'text-rendering': 'auto',
  'marker-start': 'none',
  'marker-mid': 'none',
  'marker-end': 'none',
  'clip-rule': 'nonzero',
  'paint-order': 'normal',
  'font-family': '',
  'font-size': '16',
  'font-weight': '400',
  'font-style': 'normal',
  'font-variant': 'normal',
  'font-stretch': 'normal',
  'text-anchor': 'start',
  'letter-spacing': 'normal',
  'word-spacing': 'normal',
  'dominant-baseline': 'auto',
  'writing-mode': 'horizontal-tb',
  direction: 'ltr',
  'white-space': 'normal',
  'line-height': 'normal',
};
const OWN = new Set([
  'opacity',
  'clip-path',
  'mask',
  'filter',
  'mix-blend-mode',
  'isolation',
  'display',
  'vector-effect',
  'transform',
  'transform-origin',
  'transform-box',
  'alignment-baseline',
  'baseline-shift',
  'text-decoration',
  'overflow',
]);
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (a: M, b: M): M =>
  a === I
    ? b
    : b === I
      ? a
      : [
          a[0] * b[0] + a[2] * b[1],
          a[1] * b[0] + a[3] * b[1],
          a[0] * b[2] + a[2] * b[3],
          a[1] * b[2] + a[3] * b[3],
          a[0] * b[4] + a[2] * b[5] + a[4],
          a[1] * b[4] + a[3] * b[5] + a[5],
        ];
const inv = (m: M): M => {
  const d = m[0] * m[3] - m[1] * m[2];
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
};
/** The scale of a matrix that turns, moves, mirrors and scales evenly; 0 for any other. */
const even = (m: M) => {
  const a = Math.hypot(m[0], m[1]),
    b = Math.hypot(m[2], m[3]);
  return Math.abs(a - b) <= 1e-4 * a && Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-4 * a * b ? a : 0;
};
const num = (v: number, d = 6) => {
  const s = String(Number(v.toFixed(d)));
  return s.replace(/^(-?)0\./, '$1.');
};
const mtx = (m: M) =>
  m[1] === 0 && m[2] === 0 && m[0] === 1 && m[3] === 1
    ? `translate(${num(m[4])} ${num(m[5])})`
    : `matrix(${m.map((v) => String(Number(v.toPrecision(9)))).join(' ')})`;
const esc = (s: string) =>
  s
    .replace(/&(?!#?\w+;)/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
const unesc = (s: string) =>
  s.includes('&')
    ? s
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    : s;
const UNIT: Record<string, number> = { px: 1, pt: 4 / 3, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pc: 16, '': 1 };
function len(v: string | undefined, whole = NaN, em = 16, or = 0): number {
  if (v === undefined || v === '') return or;
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(%|[a-z]*)\s*$/i.exec(v);
  if (!m) throw new CannotShrink(`the length “${v}”`);
  const n = Number(m[1]),
    u = m[2].toLowerCase();
  const k = u === '%' ? whole / 100 : u === 'em' ? em : u === 'ex' ? em / 2 : UNIT[u];
  if (k === undefined || Number.isNaN(k)) throw new CannotShrink(`the length “${v}”`);
  return n * k;
}
function matrix(s: string | undefined): M {
  if (!s) return I;
  let r: M = I;
  for (const t of s.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = t[2]
      .trim()
      .split(/[\s,]+/)
      .map((x) => parseFloat(x));
    if (a.some(Number.isNaN)) throw new CannotShrink('a transform');
    const rad = ((a[0] || 0) * Math.PI) / 180,
      c = Math.cos(rad),
      n = Math.sin(rad);
    let x: M;
    switch (t[1]) {
      case 'matrix':
        x = a as M;
        break;
      case 'translate':
      case 'translateX':
        x = [1, 0, 0, 1, a[0], a[1] ?? 0];
        break;
      case 'scale':
        x = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
        break;
      case 'rotate':
        x = mul(mul([1, 0, 0, 1, a[1] ?? 0, a[2] ?? 0], [c, n, -n, c, 0, 0]), [1, 0, 0, 1, -(a[1] ?? 0), -(a[2] ?? 0)]);
        break;
      case 'skewX':
        x = [1, 0, Math.tan(rad), 1, 0, 0];
        break;
      case 'skewY':
        x = [1, Math.tan(rad), 0, 1, 0, 0];
        break;
      default:
        throw new CannotShrink(`the transform “${t[1]}”`);
    }
    r = mul(r, x);
  }
  return r;
}
/** Colour as #rrggbb or a name, and its opacity. */
function colour(v: string): [string, number] {
  v = v.trim();
  if (v === 'transparent') return ['none', 1];
  const h = /^#([\da-f]{3,8})$/i.exec(v);
  if (h) {
    let x = h[1].toLowerCase();
    if (x.length < 5) x = [...x].map((c) => c + c).join('');
    return [`#${x.slice(0, 6)}`, x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1];
  }
  const r = /^rgba?\(([^)]*)\)$/i.exec(v);
  if (r) {
    const a = r[1].trim().split(/[\s,/]+/),
      c = a
        .slice(0, 3)
        .map((x) => Math.max(0, Math.min(255, Math.round(parseFloat(x) * (x.endsWith('%') ? 2.55 : 1)))));
    if (c.some(Number.isNaN)) throw new CannotShrink(`the colour “${v}”`);
    return [
      `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`,
      a[3] === undefined ? 1 : parseFloat(a[3]) * (a[3].endsWith('%') ? 0.01 : 1),
    ];
  }
  return [
    v === 'black' ? '#000000' : v === 'white' ? '#ffffff' : v === 'red' ? '#ff0000' : v === 'blue' ? '#0000ff' : v,
    1,
  ];
}
const short = (c: string) => c.replace(/^#(.)\1(.)\2(.)\3$/, '#$1$2$3');
const opac = (v: string | undefined) =>
  v === undefined ? 1 : Math.max(0, Math.min(1, parseFloat(v) * (v.trim().endsWith('%') ? 0.01 : 1)));

export function shrinkSvg(src: string, o: ShrinkOptions = {}): { svg: string; report: ShrinkReport } {
  const width = o.width ?? 7.16,
    shift = o.shift ?? 1 / 1200;
  const rep: ShrinkReport = {
    before: src.length,
    after: 0,
    parts: 0,
    partsAfter: 0,
    points: 0,
    pointsAfter: 0,
    hidden: 0,
    joined: 0,
    meshCells: 0,
    kept: 0,
    images: 0,
    notes: [],
  };
  const note = (s: string) => {
    if (!rep.notes.includes(s)) rep.notes.push(s);
  };
  const dt = src.slice(0, 20000);
  if (dt.includes('<!ENTITY')) {
    const e = Object.fromEntries([...dt.matchAll(/<!ENTITY\s+(\w+)\s+"([^"]*)"/g)].map((x) => [x[1], x[2]]));
    src = src.replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?[^>]*>/i, '').replace(/&(\w+);/g, (m, n) => e[n] ?? m);
  }

  // ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────
  type Tag = { name: string; a: Record<string, string>; end: number; empty: boolean; at: number };
  const bad = (why: string): never => {
    throw new CannotShrink(why);
  };
  function tag(at: number): Tag {
    let i = at + 1;
    const s = i;
    for (let c = src.charCodeAt(i); c > 32 && c !== 62 && c !== 47; c = src.charCodeAt(++i));
    const name = src.slice(s, i),
      a: Record<string, string> = {};
    for (;;) {
      let c = src.charCodeAt(i);
      while (c <= 32) c = src.charCodeAt(++i);
      if (c === 62) return { name, a, end: i + 1, empty: false, at };
      if (c === 47) return { name, a, end: src.indexOf('>', i) + 1, empty: true, at };
      if (c !== c) bad('it ends in the middle');
      const n = i;
      while (c > 32 && c !== 61) c = src.charCodeAt(++i);
      const k = src.slice(n, i);
      while (src.charCodeAt(i) !== 61) {
        if (i++ > src.length) bad('it is damaged');
      }
      i++;
      c = src.charCodeAt(i);
      while (c <= 32) c = src.charCodeAt(++i);
      if (c !== 34 && c !== 39) bad('it is damaged');
      const q = src.indexOf(c === 34 ? '"' : "'", i + 1);
      if (q < 0) bad('it ends in the middle');
      a[k] = src.slice(i + 1, q);
      i = q + 1;
    }
  }
  /** The next tag at or after `i`: an element's start, or −(end of the closing tag) − 1. */
  function next(i: number): number {
    for (;;) {
      i = src.indexOf('<', i);
      if (i < 0) bad('it ends in the middle');
      const c = src.charCodeAt(i + 1);
      if (c === 47) return -src.indexOf('>', i) - 2;
      if (c !== 33 && c !== 63) return i;
      const z = c === 63 ? '?>' : src.startsWith('<!--', i) ? '-->' : src.startsWith('<![CDATA[', i) ? ']]>' : '>';
      i = src.indexOf(z, i) + z.length;
      if (i < z.length) bad('it ends in the middle');
    }
  }
  function skip(t: Tag): number {
    if (t.empty) return t.end;
    let i = t.end;
    for (;;) {
      const n = next(i);
      if (n < 0) return -n - 1;
      i = skip(tag(n));
    }
  }
  const found = new Map<string, number>();
  function byId(id: string): number {
    let at = found.get(id);
    if (at !== undefined) return at;
    at = -1;
    for (const q of ['"', "'"])
      for (let i = src.indexOf(`id=${q}${id}${q}`); i >= 0 && at < 0; i = src.indexOf(`id=${q}${id}${q}`, i + 1))
        if (src.charCodeAt(i - 1) <= 32) at = src.lastIndexOf('<', i);
    found.set(id, at);
    return at;
  }

  // ── Style ────────────────────────────────────────────────────────────────────────────────────────────────
  type Rule = { tag: string; id: string; cls: string[]; w: number; d: [string, string][] };
  const rules: Rule[] = [];
  const decls = (s: string): [string, string][] => {
    const r: [string, string][] = [];
    for (const x of s.split(';')) {
      const i = x.indexOf(':');
      if (i > 0)
        r.push([
          x.slice(0, i).trim().toLowerCase(),
          x
            .slice(i + 1)
            .replace(/!important/, '')
            .trim(),
        ]);
    }
    return r;
  };
  for (let i = src.indexOf('<style'); i >= 0; i = src.indexOf('<style', i + 6)) {
    const t = tag(i);
    if (t.empty) continue;
    let css = src
      .slice(t.end, src.indexOf('</style', t.end))
      .replace(/<!\[CDATA\[|\]\]>|<!--|-->/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/&gt;/g, '>');
    css = css.replace(/@(charset|import|namespace)[^;]*;/g, '');
    if (css.includes('@')) bad('its style sheet has @ rules');
    for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const sel of r[1].split(',')) {
        const m = /^(\*|[a-z][\w-]*)?((?:[.#][\w-]+)*)$/i.exec(sel.trim());
        if (!m) bad(`the style rule “${sel.trim()}”`);
        const parts = m![2].match(/[.#][\w-]+/g) ?? [],
          id = parts.find((x) => x[0] === '#')?.slice(1) ?? '',
          cls = parts.filter((x) => x[0] === '.').map((x) => x.slice(1));
        rules.push({
          tag: m![1] === '*' ? '' : (m![1] ?? ''),
          id,
          cls,
          w: (id ? 10000 : 0) + cls.length * 100 + (m![1] && m![1] !== '*' ? 1 : 0),
          d: decls(r[2]),
        });
      }
  }
  rules.sort((a, b) => a.w - b.w);
  const anyId = rules.some((r) => r.id),
    anyTag = rules.some((r) => r.tag);
  const sheet = (name: string, a: Record<string, string>) => {
    const c = a.class?.trim().split(/\s+/) ?? [],
      r: [string, string][] = [];
    for (const x of rules)
      if ((!x.tag || x.tag === name) && (!x.id || x.id === a.id) && x.cls.every((k) => c.includes(k))) r.push(...x.d);
    return r;
  };
  const styles = new Map<string, Style>();
  const intern = (p: Record<string, string>): Style => {
    const k = Object.values(p).join('\u0001');
    let s = styles.get(k);
    if (!s) styles.set(k, (s = { id: styles.size, p, kids: new Map() }));
    return s;
  };
  function styled(parent: Style, name: string, a: Record<string, string>): Own {
    let key = rules.length ? `${a.class ?? ''}|${anyId ? (a.id ?? '') : ''}|${anyTag ? name : ''}|` : '';
    for (const k in a)
      if (k === 'style' || INHERIT[k] !== undefined || (OWN.has(k) && k !== 'transform')) key += `${k}=${a[k]};`;
    const hit = parent.kids.get(key);
    if (hit) return hit;
    const p = { ...parent.p },
      own: Record<string, string> = {};
    let changed = false;
    const set = (k: string, v: string) => {
      v = unesc(v);
      if (k === 'font') {
        const m =
          /^((?:(?:normal|italic|oblique|bold|bolder|lighter|small-caps|\d00)\s+)*)([\d.]+(?:px|pt|em|%)?)(?:\/\S+)?\s+(.+)$/.exec(
            v,
          );
        if (!m) bad(`the font “${v}”`);
        set('font-style', /italic|oblique/.exec(m![1])?.[0] ?? 'normal');
        set('font-weight', /bold|\d00/.exec(m![1])?.[0] ?? '400');
        set('font-size', m![2]);
        set('font-family', m![3]);
        return;
      }
      if (k === 'marker') {
        for (const x of ['start', 'mid', 'end']) set(`marker-${x}`, v);
        return;
      }
      if (OWN.has(k)) {
        if (k === 'transform' || k === 'transform-origin') bad('a transform in a style');
        own[k] = v;
        return;
      }
      if (INHERIT[k] === undefined || v === 'inherit') return;
      if (v === 'initial') v = INHERIT[k];
      if (k === 'font-size') {
        const n: Record<string, string> = {
            medium: '16',
            small: '13',
            'x-small': '10',
            'xx-small': '9',
            large: '18',
            'x-large': '24',
          },
          b = Number(parent.p[k]);
        v = num(len(n[v] ?? v, b, b), 5);
        if (v.startsWith('.')) v = `0${v}`;
      }
      if (k === 'font-weight') v = v === 'normal' ? '400' : v === 'bold' ? '700' : v;
      if (k === 'stroke-width') v = String(len(v, Math.hypot(vb[2], vb[3]) / Math.SQRT2, Number(p['font-size'])));
      if (p[k] !== v) {
        p[k] = v;
        changed = true;
      }
    };
    for (const k in a)
      if (k !== 'style' && k !== 'transform' && k !== 'transform-origin' && (INHERIT[k] !== undefined || OWN.has(k)))
        set(k, a[k]);
    if (rules.length) for (const [k, v] of sheet(name, a)) set(k, v);
    if (a.style) for (const [k, v] of decls(unesc(a.style))) set(k, v);
    const r = { st: changed ? intern(p) : parent, own };
    parent.kids.set(key, r);
    return r;
  }
  function paint(s: Style): Paint {
    if (s.painted) return s.painted;
    const p = s.p,
      of = (v: string) => (/^currentcolor$/i.test(v) ? p.color : v);
    const [fill, fa] = colour(of(p.fill)),
      [stroke, sa] = colour(of(p.stroke));
    const fo = opac(p['fill-opacity']) * fa,
      so = opac(p['stroke-opacity']) * sa,
      sw = Number(p['stroke-width']);
    let dash: number[] = [];
    if (p['stroke-dasharray'] !== 'none') {
      dash = p['stroke-dasharray']
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((x) => len(x));
      if (!dash.some((x) => x > 0)) dash = [];
    }
    const r: Paint = {
      fill: fo > 0 ? fill : 'none',
      fo,
      rule: p['fill-rule'],
      stroke: so > 0 && sw > 0 ? stroke : 'none',
      so,
      sw,
      cap: p['stroke-linecap'],
      join: p['stroke-linejoin'],
      ml: Number(p['stroke-miterlimit']),
      dash,
      off: len(p['stroke-dashoffset']),
      sr: p['shape-rendering'],
      hidden: p.visibility !== 'visible',
      ok:
        !/url\(/.test(fill + stroke) &&
        p['marker-start'] === 'none' &&
        p['marker-mid'] === 'none' &&
        p['marker-end'] === 'none' &&
        /^(normal|fill)/.test(p['paint-order']),
      key: '',
    };
    r.key = [
      r.fill,
      r.fill === 'none' ? '' : `${r.fo} ${r.rule}`,
      r.stroke,
      r.stroke === 'none' ? '' : [r.so, r.sw, r.cap, r.join, r.ml, dash.join(','), dash.length ? r.off : ''].join(' '),
      r.sr,
    ].join('|');
    return (s.painted = r);
  }
  const styleAttrs = (s: Style, only: (k: string) => boolean = () => true) => {
    let r = '';
    for (const k in s.p) {
      let v = s.p[k];
      if (v === INHERIT[k] || !only(k) || k === 'color') continue;
      if (/^currentcolor$/i.test(v)) v = s.p.color;
      r += k === 'white-space' || k === 'line-height' ? '' : ` ${k}="${esc(v)}"`;
    }
    return s.p['white-space'] !== 'normal' && only('white-space')
      ? `${r} style="white-space:${s.p['white-space']}"`
      : r;
  };

  // ── Shapes ───────────────────────────────────────────────────────────────────────────────────────────────
  let P = new Float64Array(1 << 16),
    np = 0,
    O = new Uint8Array(1 << 14),
    no = 0,
    ngeo = 0; // 0 move, 1 line, 2 curve, 3 close
  const pt = (x: number, y: number) => {
      if (np + 2 > P.length) {
        const q = new Float64Array(P.length * 2);
        q.set(P);
        P = q;
      }
      P[np++] = x;
      P[np++] = y;
    },
    op = (c: number) => {
      if (no + 1 > O.length) {
        const q = new Uint8Array(O.length * 2);
        q.set(O);
        O = q;
      }
      O[no++] = c;
    };
  const parsed = new Map<string, Geo>();
  function arc(
    x1: number,
    y1: number,
    rx: number,
    ry: number,
    rot: number,
    large: boolean,
    sweep: boolean,
    x2: number,
    y2: number,
  ) {
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) {
      op(1);
      pt(x2, y2);
      return;
    }
    const f = (rot * Math.PI) / 180,
      c = Math.cos(f),
      s = Math.sin(f),
      dx = (x1 - x2) / 2,
      dy = (y1 - y2) / 2,
      a = c * dx + s * dy,
      b = -s * dx + c * dy;
    const l = (a * a) / (rx * rx) + (b * b) / (ry * ry);
    if (l > 1) {
      rx *= Math.sqrt(l);
      ry *= Math.sqrt(l);
    }
    const q =
        Math.sqrt(
          Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a)),
        ) * (large === sweep ? -1 : 1),
      cx = (q * rx * b) / ry,
      cy = (-q * ry * a) / rx,
      mx = c * cx - s * cy + (x1 + x2) / 2,
      my = s * cx + c * cy + (y1 + y2) / 2;
    const t1 = Math.atan2((b - cy) / ry, (a - cx) / rx);
    let d = Math.atan2((-b - cy) / ry, (-a - cx) / rx) - t1;
    if (sweep && d < 0) d += 2 * Math.PI;
    if (!sweep && d > 0) d -= 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 4) - 1e-9)),
      st = d / n,
      k = (4 / 3) * Math.tan(st / 4),
      at = (u: number, v: number) => pt(mx + c * rx * u - s * ry * v, my + s * rx * u + c * ry * v);
    for (let i = 0; i < n; i++) {
      const u = t1 + i * st,
        v = u + st;
      op(2);
      at(Math.cos(u) - k * Math.sin(u), Math.sin(u) + k * Math.cos(u));
      at(Math.cos(v) + k * Math.sin(v), Math.sin(v) - k * Math.cos(v));
      if (i === n - 1) pt(x2, y2);
      else at(Math.cos(v), Math.sin(v));
    }
  }
  function geo(fill: () => void, circle: Geo['circle'] = null): Geo {
    const a = no,
      b = np;
    fill();
    let subs = 0,
      curved = false,
      closed = true;
    for (let i = a; i < no; i++) {
      const c = O[i];
      if (c === 0) {
        subs++;
        if (i > a && O[i - 1] !== 3) closed = false;
      } else if (c === 2) curved = true;
    }
    if (no > a && O[no - 1] !== 3) closed = false;
    const g: Geo = { id: ngeo++, op: a, ops: no - a, pt: b, pts: np - b, subs, curved, closed, circle, shared: false };
    if (!circle && subs === 1 && curved && g.pts <= 60) g.circle = round(g);
    rep.points += g.pts / 2;
    return g;
  }
  /** Many programs write a round marker as curves. */
  function round(g: Geo): Geo['circle'] {
    let x0 = 1e99,
      y0 = 1e99,
      x1 = -1e99,
      y1 = -1e99,
      i = g.pt;
    const on: number[] = [];
    for (let k = g.op; k < g.op + g.ops; k++) {
      const c = O[k];
      if (c === 3) continue;
      if (
        c === 1 &&
        Math.hypot(P[i] - on[on.length - 2], P[i + 1] - on[on.length - 1]) > 1e-9 &&
        Math.hypot(P[i] - on[0], P[i + 1] - on[1]) > 1e-9
      )
        return null;
      if (c === 2) {
        const a = on[on.length - 2],
          b = on[on.length - 1];
        on.push((a + 3 * P[i] + 3 * P[i + 2] + P[i + 4]) / 8, (b + 3 * P[i + 1] + 3 * P[i + 3] + P[i + 5]) / 8);
        i += 4;
      }
      on.push(P[i], P[i + 1]);
      i += 2;
    }
    for (let k = 0; k < on.length; k += 2) {
      x0 = Math.min(x0, on[k]);
      x1 = Math.max(x1, on[k]);
      y0 = Math.min(y0, on[k + 1]);
      y1 = Math.max(y1, on[k + 1]);
    }
    const r = (x1 - x0) / 2,
      cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2;
    if (!(r > 0) || Math.abs(y1 - y0 - 2 * r) > 0.01 * r) return null;
    if (Math.hypot(on[0] - on[on.length - 2], on[1] - on[on.length - 1]) > 0.01 * r) return null;
    let turn = 0;
    for (let k = 0; k < on.length; k += 2) {
      if (Math.abs(Math.hypot(on[k] - cx, on[k + 1] - cy) - r) > 0.006 * r) return null;
      if (k) {
        const a = on[k - 2] - cx,
          b = on[k - 1] - cy,
          c = on[k] - cx,
          d = on[k + 1] - cy;
        turn += Math.atan2(a * d - b * c, a * c + b * d);
      }
    }
    return Math.abs(Math.abs(turn) - 2 * Math.PI) < 0.05 ? [cx, cy, r] : null;
  }
  const POW = Array.from({ length: 23 }, (_, i) => 10 ** i);
  function pathGeo(d: string): Geo {
    if (d.length < 400) {
      const h = parsed.get(d);
      if (h) {
        h.shared = true;
        rep.points += h.pts / 2;
        return h;
      }
    }
    const g = geo(() => {
      let i = 0,
        x = 0,
        y = 0,
        sx = 0,
        sy = 0,
        cx = 0,
        cy = 0,
        last = 0,
        open = false;
      const n = d.length;
      const more = () => {
        let c = d.charCodeAt(i);
        while (c <= 32 || c === 44) c = d.charCodeAt(++i);
        return (c >= 48 && c <= 57) || c === 45 || c === 46 || c === 43;
      };
      const val = () => {
        if (!more()) bad('a damaged path');
        const s = i;
        let c = d.charCodeAt(i),
          neg = false,
          m = 0,
          digits = 0,
          frac = 0;
        if (c === 45 || c === 43) {
          neg = c === 45;
          c = d.charCodeAt(++i);
        }
        while (c >= 48 && c <= 57) {
          m = m * 10 + c - 48;
          digits++;
          c = d.charCodeAt(++i);
        }
        if (c === 46) {
          c = d.charCodeAt(++i);
          while (c >= 48 && c <= 57) {
            m = m * 10 + c - 48;
            digits++;
            frac++;
            c = d.charCodeAt(++i);
          }
        }
        if (!digits) bad('a damaged path');
        if (c === 101 || c === 69) {
          c = d.charCodeAt(++i);
          if (c === 45 || c === 43) c = d.charCodeAt(++i);
          while (c >= 48 && c <= 57) c = d.charCodeAt(++i);
          return Number(d.slice(s, i));
        }
        if (digits > 15) return Number(d.slice(s, i));
        const v = m / POW[frac];
        return neg ? -v : v;
      };
      const flag = () => {
        more();
        const c = d.charCodeAt(i++);
        if (c !== 48 && c !== 49) bad('a damaged path');
        return c === 49;
      };
      const begin = () => {
        if (!open) {
          op(0);
          pt(x, y);
          open = true;
        }
      };
      while (i < n) {
        let c = d.charCodeAt(i);
        if (c <= 32 || c === 44) {
          i++;
          continue;
        }
        i++;
        let first = true;
        const rel = c > 96;
        if (rel) c -= 32;
        if (c === 90) {
          if (open) {
            op(3);
            open = false;
          }
          x = sx;
          y = sy;
          last = 90;
          continue;
        }
        if (!'MLHVCSQTA'.includes(String.fromCharCode(c))) bad('a damaged path');
        while (first || more()) {
          const bx = rel ? x : 0,
            by = rel ? y : 0;
          switch (c) {
            case 77: {
              x = bx + val();
              y = by + val();
              if (first) {
                sx = x;
                sy = y;
                open = false;
                begin();
              } else {
                op(1);
                pt(x, y);
              }
              break;
            }
            case 76:
              begin();
              x = bx + val();
              y = by + val();
              op(1);
              pt(x, y);
              break;
            case 72:
              begin();
              x = bx + val();
              op(1);
              pt(x, y);
              break;
            case 86:
              begin();
              y = by + val();
              op(1);
              pt(x, y);
              break;
            case 67:
            case 83: {
              begin();
              let a = x,
                b = y;
              if (c === 67) {
                a = bx + val();
                b = by + val();
              } else if (last === 67 || last === 83) {
                a = 2 * x - cx;
                b = 2 * y - cy;
              }
              cx = bx + val();
              cy = by + val();
              x = bx + val();
              y = by + val();
              op(2);
              pt(a, b);
              pt(cx, cy);
              pt(x, y);
              break;
            }
            case 81:
            case 84: {
              begin();
              if (c === 81) {
                cx = bx + val();
                cy = by + val();
              } else if (last === 81 || last === 84) {
                cx = 2 * x - cx;
                cy = 2 * y - cy;
              } else {
                cx = x;
                cy = y;
              }
              const a = x,
                b = y;
              x = bx + val();
              y = by + val();
              op(2);
              pt(a + (2 / 3) * (cx - a), b + (2 / 3) * (cy - b));
              pt(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y));
              pt(x, y);
              break;
            }
            case 65: {
              begin();
              const rx = val(),
                ry = val(),
                t = val(),
                l = flag(),
                s = flag(),
                a = x,
                b = y;
              x = bx + val();
              y = by + val();
              arc(a, b, rx, ry, t, l, s, x, y);
              break;
            }
          }
          last = c;
          first = false;
        }
      }
    });
    if (d.length < 400) {
      if (parsed.size > 50000) parsed.clear();
      parsed.set(d, g);
    }
    return g;
  }
  const poly = (p: number[], close: boolean) =>
    geo(() => {
      for (let i = 0; i + 1 < p.length; i += 2) {
        op(i ? 1 : 0);
        pt(p[i], p[i + 1]);
      }
      if (close && p.length) op(3);
    });
  const oval = (cx: number, cy: number, rx: number, ry: number) =>
    geo(
      () => {
        op(0);
        pt(cx + rx, cy);
        arc(cx + rx, cy, rx, ry, 0, false, true, cx - rx, cy);
        arc(cx - rx, cy, rx, ry, 0, false, true, cx + rx, cy);
        op(3);
      },
      rx === ry ? [cx, cy, rx] : null,
    );
  function basic(n: string, a: Record<string, string>, em: number): Geo | null {
    const X = (k: string, or = 0) => len(a[k], vb[2], em, or),
      Y = (k: string, or = 0) => len(a[k], vb[3], em, or),
      D = Math.hypot(vb[2], vb[3]) / Math.SQRT2;
    switch (n) {
      case 'path':
        return a.d ? pathGeo(a.d) : null;
      case 'line':
        return poly([X('x1'), Y('y1'), X('x2'), Y('y2')], false);
      case 'polyline':
      case 'polygon': {
        const p = (a.points ?? '').trim();
        return p ? poly(p.split(/[\s,]+/).map(Number), n === 'polygon') : null;
      }
      case 'circle': {
        const r = len(a.r, D, em);
        return r > 0 ? oval(X('cx'), Y('cy'), r, r) : null;
      }
      case 'ellipse': {
        const rx = X('rx'),
          ry = Y('ry');
        return rx > 0 && ry > 0 ? oval(X('cx'), Y('cy'), rx, ry) : null;
      }
      case 'rect': {
        const x = X('x'),
          y = Y('y'),
          w = X('width'),
          h = Y('height');
        if (!(w > 0 && h > 0)) return null;
        let rx = a.rx ? X('rx') : a.ry ? Y('ry') : 0,
          ry = a.ry ? Y('ry') : rx;
        rx = Math.min(rx, w / 2);
        ry = Math.min(ry, h / 2);
        if (!rx || !ry) return poly([x, y, x + w, y, x + w, y + h, x, y + h], true);
        return geo(() => {
          op(0);
          pt(x + rx, y);
          op(1);
          pt(x + w - rx, y);
          arc(x + w - rx, y, rx, ry, 0, false, true, x + w, y + ry);
          op(1);
          pt(x + w, y + h - ry);
          arc(x + w, y + h - ry, rx, ry, 0, false, true, x + w - rx, y + h);
          op(1);
          pt(x + rx, y + h);
          arc(x + rx, y + h, rx, ry, 0, false, true, x, y + h - ry);
          op(1);
          pt(x, y + ry);
          arc(x, y + ry, rx, ry, 0, false, true, x + rx, y);
          op(3);
        });
      }
    }
    return null;
  }
  function boxOf(g: Geo, m: M, pad: number): Box {
    let a = 1e99,
      b = 1e99,
      c = -1e99,
      d = -1e99;
    for (let i = g.pt, e = g.pt + g.pts; i < e; i += 2) {
      const x = m[0] * P[i] + m[2] * P[i + 1] + m[4],
        y = m[1] * P[i] + m[3] * P[i + 1] + m[5];
      if (x < a) a = x;
      if (x > c) c = x;
      if (y < b) b = y;
      if (y > d) d = y;
    }
    return [a - pad, b - pad, c + pad, d + pad];
  }

  // ── The root and the grid ────────────────────────────────────────────────────────────────────────────────
  const rootAt = next(0);
  if (rootAt < 0) bad('no drawing in it');
  const root = tag(rootAt);
  if (root.name !== 'svg') bad(`it starts with <${root.name}>`);
  let vb = (root.a.viewBox ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) {
    vb = [0, 0, len(root.a.width, NaN), len(root.a.height, NaN)];
    if (!(vb[2] > 0 && vb[3] > 0)) bad('it gives no size');
  }
  /** The limit in units of the drawing, and the grid all numbers are rounded to. */
  const eps = (vb[2] / width) * shift,
    e10 = 10 ** Math.floor(Math.log10(eps / 4)),
    Q = Number(((eps / 4 / e10 >= 5 ? 5 : eps / 4 / e10 >= 2 ? 2 : 1) * e10).toPrecision(3));

  // ── Walking ──────────────────────────────────────────────────────────────────────────────────────────────
  type Ctx = { m: M; st: Style; clip: Clip; out: Leaf[]; deep: number /** The matrix of the style root. */ };
  const NOCLIP: Clip = { key: '', list: [], box: [-1e99, -1e99, 1e99, 1e99] };
  const clips = new Map<string, Clip>();
  const ref = (v: string | undefined) => /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(v ?? '')?.[1] ?? '';
  function clipped(c: Clip, id: string, m: M): Clip {
    const key = `${c.key}/${id}@${m.join(' ')}`;
    let r = clips.get(key);
    if (r) return r;
    let box: Box | null = null;
    const at = byId(id);
    if (at < 0) r = c;
    else {
      const t = tag(at);
      const k = t.empty ? -1 : next(t.end);
      if (k >= 0 && !/objectBoundingBox/.test(t.a.clipPathUnits ?? '') && !t.a.transform && !t.a['clip-path']) {
        const e = tag(k);
        if (
          e.name === 'rect' &&
          !e.a.transform &&
          !e.a.rx &&
          !e.a['clip-path'] &&
          next(skip(e)) < 0 &&
          m[1] === 0 &&
          m[2] === 0
        ) {
          const x = len(e.a.x, vb[2]),
            y = len(e.a.y, vb[3]),
            w = len(e.a.width, vb[2]),
            h = len(e.a.height, vb[3]);
          const u = [m[0] * x + m[4], m[0] * (x + w) + m[4]],
            v = [m[3] * y + m[5], m[3] * (y + h) + m[5]];
          if (c.box)
            box = [
              Math.max(c.box[0], Math.min(...u)),
              Math.max(c.box[1], Math.min(...v)),
              Math.min(c.box[2], Math.max(...u)),
              Math.min(c.box[3], Math.max(...v)),
            ];
        }
      }
      r = { key, list: [...c.list, { url: id, m }], box };
    }
    clips.set(key, r);
    return r;
  }
  const wrap = (c: Clip, m: M, body: string, attrs = '') => {
    let pre = '',
      post = '',
      at = I;
    for (const x of c.list) {
      const t = mul(inv(at), x.m);
      pre += `<g${t.every((v, i) => Math.abs(v - I[i]) < 1e-9) ? '' : ` transform="${mtx(t)}"`} clip-path="url(#${x.url})">`;
      post += '</g>';
      at = x.m;
    }
    const t = mul(inv(at), m);
    const same = t.every((v, i) => Math.abs(v - I[i]) < 1e-9);
    return same && !attrs
      ? pre + body + post
      : `${pre}<g${same ? '' : ` transform="${mtx(t)}"`}${attrs}>${body}</g>${post}`;
  };
  /** An element with everything in it, its style sheet written into it. */
  function verbatim(at: number): string {
    const t = tag(at),
      end = skip(t);
    if (!rules.length && !/<!--|inkscape:|sodipodi:/.test(src.slice(at, Math.min(end, at + 1e6))))
      return src.slice(at, end);
    const one = (t2: Tag): string => {
      const css = sheet(t2.name, t2.a).filter(([k]) => k !== 'font' || true),
        a = { ...t2.a };
      delete a.class;
      if (css.length) a.style = `${css.map(([k, v]) => `${k}:${v}`).join(';')}${a.style ? `;${a.style}` : ''}`;
      let s = `<${t2.name}`;
      for (const k in a) if (!/^(inkscape|sodipodi):/.test(k)) s += ` ${k}="${a[k].replace(/"/g, '&quot;')}"`;
      if (t2.empty) return `${s}/>`;
      s += '>';
      let i = t2.end;
      for (;;) {
        const n = next(i);
        if (n < 0) {
          const close = src.lastIndexOf('</', -n - 2);
          return `${s + src.slice(i, close).replace(/<!--[\s\S]*?-->/g, '')}</${t2.name}>`;
        }
        s += src.slice(i, n).replace(/<!--[\s\S]*?-->/g, '');
        const c = tag(n);
        if (!/^(inkscape|sodipodi):|^(metadata|script)$/.test(c.name)) s += one(c);
        i = skip(c);
      }
    };
    return one(t);
  }
  const SKIP = new Set([
    'defs',
    'style',
    'metadata',
    'script',
    'title',
    'desc',
    'linearGradient',
    'radialGradient',
    'pattern',
    'clipPath',
    'mask',
    'marker',
    'symbol',
    'filter',
    'font',
    'font-face',
    'animate',
    'animateTransform',
    'animateMotion',
    'set',
    'view',
  ]);
  const tint = (s: Style) => (s.p.color === '#000' ? '' : ` color="${esc(s.p.color)}"`);
  function keep(t: Tag, c: Ctx, box: Box | null = null) {
    rep.kept++;
    c.out.push({ k: 2, xml: wrap(c.clip, c.m, verbatim(t.at), styleAttrs(c.st) + tint(c.st)), box });
  }
  function children(t: Tag, c: Ctx): number {
    if (t.empty) return t.end;
    let i = t.end;
    for (;;) {
      const n = next(i);
      if (n < 0) return -n - 1;
      i = element(tag(n), c);
    }
  }
  function element(t: Tag, c: Ctx, viaUse = false): number {
    const name = t.name;
    if (SKIP.has(name) && !(viaUse && name === 'symbol')) return skip(t);
    if (name.includes(':')) return skip(t);
    if (c.deep > 200) bad('groups in groups without end');
    if (name === 'switch' || name === 'foreignObject' || (name === 'svg' && t !== root)) {
      rep.parts++;
      keep(t, c);
      return skip(t);
    }
    const { st, own } = styled(c.st, name, t.a);
    if (own.display === 'none') return skip(t);
    let m = t.a.transform ? mul(c.m, matrix(t.a.transform)) : c.m;
    if (t.a['transform-origin']) bad('a transform origin');
    if (name === 'use') {
      const em = Number(st.p['font-size']),
        x = len(t.a.x, vb[2], em),
        y = len(t.a.y, vb[3], em);
      if (x || y) m = mul(m, [1, 0, 0, 1, x, y]);
    }
    let clip = c.clip;
    const cp = own['clip-path'];
    if (cp && cp !== 'none') {
      const id = ref(cp);
      if (!id) {
        rep.parts++;
        keep(t, c);
        return skip(t);
      }
      const at = byId(id);
      if (at >= 0 && /objectBoundingBox/.test(tag(at).a.clipPathUnits ?? '')) {
        rep.parts++;
        keep(t, c);
        return skip(t);
      }
      clip = clipped(clip, id, m);
    }
    const op1 = opac(own.opacity),
      on = (v: string | undefined) => v !== undefined && v !== 'none' && v !== 'normal' && v !== 'auto',
      fancy = on(own.mask) || on(own.filter) || on(own['mix-blend-mode']) || on(own.isolation);
    if (!op1 && !fancy) return skip(t);
    if (name === 'g' || name === 'a' || name === 'svg' || (viaUse && name === 'symbol')) {
      if (viaUse && name === 'symbol' && t.a.viewBox) bad('a symbol with its own frame');
      if (op1 === 1 && !fancy) return children(t, { m, st, clip, out: c.out, deep: c.deep + 1 });
      // Shown through as one: worked on by itself, and put back as one.
      const inner: Leaf[] = [],
        end = children(t, { m, st, clip: NOCLIP, out: inner, deep: c.deep + 1 });
      if (!inner.length) return end;
      let a = op1 < 1 ? ` opacity="${op1}"` : '';
      for (const k of ['mask', 'filter']) if (on(own[k])) a += ` ${k}="${esc(own[k])}"`;
      const css = ['mix-blend-mode', 'isolation']
        .filter((k) => on(own[k]))
        .map((k) => `${k}:${own[k]}`)
        .join(';');
      if (css) a += ` style="${css}"`;
      c.out.push({
        k: 2,
        xml: wrap(clip, m, inner.length ? `<g transform="${mtx(inv(m))}">${write(inner)}</g>` : '', a),
        box: null,
      });
      return end;
    }
    if (name === 'use') {
      const id = unesc(t.a.href ?? t.a['xlink:href'] ?? '').trim(),
        at = id[0] === '#' ? byId(id.slice(1)) : -1;
      if (at < 0) return skip(t);
      const target = tag(at);
      if (
        fancy ||
        op1 < 1 ||
        target.name === 'svg' ||
        (target.name === 'symbol' && (target.a.viewBox || !/visible/.test(target.a.overflow ?? target.a.style ?? '')))
      ) {
        rep.parts++;
        keep(t, c);
        return skip(t);
      }
      element(target, { m, st, clip, out: c.out, deep: c.deep + 1 }, true);
      return skip(t);
    }
    rep.parts++;
    if (name === 'image') {
      rep.images++;
      keep(t, c);
      return skip(t);
    }
    if (name === 'text') {
      text(t, c, st, m, clip, fancy || op1 < 1 || Object.keys(own).some((k) => k !== 'clip-path' && on(own[k])));
      return skip(t);
    }
    const p = paint(st);
    if (p.hidden) return skip(t);
    const g = basic(name, t.a, Number(st.p['font-size']));
    if (!g || !g.pts) {
      if (!g && !/^(path|rect|circle|ellipse|poly)/.test(name)) {
        note(`<${name}> was kept as it is`);
        keep(t, c);
      }
      return skip(t);
    }
    const k = even(m),
      stroked = p.stroke !== 'none';
    const pad = stroked
        ? (p.sw / 2) *
          Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) *
          (p.join === 'miter' && g.pts > 4 ? Math.max(1.5, p.ml) : 1.5)
        : 0,
      box = boxOf(g, m, pad);
    if (!box.every(Number.isFinite) || box[0] > 1e90) bad('a number it could not read');
    if (fancy || !p.ok || (stroked && !k) || on(own['vector-effect'])) {
      keep(t, c, box);
      return skip(t);
    }
    if (p.fill === 'none' && !stroked) return skip(t);
    c.out.push({ k: 0, g, m, p, clip, box, op: op1, pad });
    return skip(t);
  }
  function text(t: Tag, c: Ctx, st: Style, m: M, clip: Clip, odd: boolean) {
    if (odd || t.empty) {
      if (!t.empty) keep(t, c);
      return;
    }
    const full = verbatim(t.at),
      body = full.slice(rules.length ? full.indexOf('>') + 1 : t.end - t.at, full.lastIndexOf('</'));
    const p = paint(st);
    if (p.hidden && !body.includes('<')) return;
    const fs = Number(st.p['font-size']),
      dec = Math.max(0, Math.ceil(-Math.log10(eps / 80 / Math.max(1e-9, Math.hypot(m[0], m[1])))));
    let xy = '';
    for (const k of ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust', 'xml:space'])
      if (t.a[k] !== undefined)
        xy += ` ${k}="${
          /^(x|y|dx|dy)$/.test(k) && /^[-+\d.\s,]+$/.test(t.a[k])
            ? t.a[k]
                .trim()
                .split(/[\s,]+/)
                .map((v) => num(Number(v), dec))
                .join(' ')
            : t.a[k]
        }"`;
    let box: Box | null = null;
    if (!body.includes('<') && !t.a.dx && !t.a.dy && /^[-+\d.]*$/.test((t.a.x ?? '') + (t.a.y ?? ''))) {
      const x = Number(t.a.x ?? 0),
        y = Number(t.a.y ?? 0),
        l = fs * 1.1 * body.length + fs + (p.stroke !== 'none' ? p.sw : 0);
      const u = [x - l, x + l, x - l, x + l],
        v = [y - 1.6 * fs, y - 1.6 * fs, y + fs, y + fs];
      const X = u.map((a, i) => m[0] * a + m[2] * v[i] + m[4]),
        Y = u.map((a, i) => m[1] * a + m[3] * v[i] + m[5]);
      box = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)];
    }
    c.out.push({ k: 1, text: body, xy, st, m, clip, box });
  }

  // ── The grid of printed dots, for “does it touch” and “is it hidden” ─────────────────────────────────────
  const GW = Math.max(200, Math.min(4400, Math.round(width * 600))),
    cell = vb[2] / GW,
    GH = Math.max(1, Math.min(9000, Math.ceil(vb[3] / cell)));
  const cells = (b: Box): Box => [
    Math.max(0, Math.floor((b[0] - vb[0]) / cell)),
    Math.max(0, Math.floor((b[1] - vb[1]) / cell)),
    Math.min(GW - 1, Math.floor((b[2] - vb[0]) / cell)),
    Math.min(GH - 1, Math.floor((b[3] - vb[1]) / cell)),
  ];
  const dotted = (s: Shape) => {
    const p = s.p,
      c = s.g.circle,
      k = even(s.m);
    if (!c || !k || s.op < 1) return 0;
    if (p.stroke === 'none') return p.fill === 'none' ? 0 : c[2] * k;
    return p.fill === p.stroke && p.fo === 1 && p.so === 1 && !p.dash.length ? (c[2] + p.sw / 2) * k : 0;
  };
  /** Goes from the top down and drops what is fully covered. */
  function unhide(list: Leaf[]): Leaf[] {
    let small = 0;
    for (const s of list) if (s.k === 0) small++;
    if (small < 2000) return list;
    const G = new Uint8Array(GW * GH),
      FULL = 252,
      out: Leaf[] = []; // 28 for each halving: 252 is 1/512.
    for (let n = list.length - 1; n >= 0; n--) {
      const s = list[n];
      if (s.k !== 0) {
        out.push(s);
        continue;
      }
      const [x0, y0, x1, y1] = cells(s.box);
      const wide = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (wide <= 0) {
        out.push(s);
        continue;
      }
      const r = dotted(s);
      let cx = 0,
        cy = 0,
        R = 0;
      if (r) {
        const c = s.g.circle!;
        cx = (s.m[0] * c[0] + s.m[2] * c[1] + s.m[4] - vb[0]) / cell;
        cy = (s.m[1] * c[0] + s.m[3] * c[1] + s.m[5] - vb[1]) / cell;
        R = r / cell;
      }
      if (wide <= 200000) {
        let seen = false;
        for (let y = y0; y <= y1 && !seen; y++) {
          let a = x0,
            b = x1;
          if (r) {
            const dy = Math.max(0, Math.abs(y + 0.5 - cy) - 0.5),
              h = R * R - dy * dy;
            if (h < 0) continue;
            const w = Math.sqrt(h);
            a = Math.max(x0, Math.floor(cx - w));
            b = Math.min(x1, Math.floor(cx + w));
          }
          for (let i = y * GW + a, e = y * GW + b; i <= e; i++)
            if (G[i] < FULL) {
              seen = true;
              break;
            }
        }
        if (!seen) {
          rep.hidden++;
          continue;
        }
      }
      out.push(s);
      const p = s.p;
      if (!s.clip.box || (p.fill === 'none' && !r)) continue;
      const al = p.fo * s.op,
        add = al >= 1 ? 255 : Math.floor(-28 * Math.log2(1 - al));
      if (!add) continue;
      const lim = cells(s.clip.box);
      if (s.clip.list.length) {
        lim[0]++;
        lim[1]++;
        lim[2]--;
        lim[3]--;
      }
      const fill = (y: number, a: number, b: number) => {
        if (y < lim[1] || y > lim[3]) return;
        for (let i = y * GW + Math.max(a, lim[0]), e = y * GW + Math.min(b, lim[2]); i <= e; i++) {
          const v = G[i] + add;
          G[i] = v > 255 ? 255 : v;
        }
      };
      if (r) {
        for (let y = Math.max(0, Math.ceil(cy - R)); y <= Math.min(GH - 1, Math.floor(cy + R) - 1); y++) {
          const dy = Math.max(Math.abs(y - cy), Math.abs(y + 1 - cy)),
            h = R * R - dy * dy;
          if (h <= 0) continue;
          const w = Math.sqrt(h);
          fill(y, Math.ceil(cx - w), Math.floor(cx + w) - 1);
        }
      } else if (s.g.subs === 1 && !s.g.curved && s.g.pts <= 24) {
        // Convex shapes: a dot is covered when the shape spans it at its upper and its lower edge.
        const X: number[] = [],
          Y: number[] = [];
        for (let i = s.g.pt; i < s.g.pt + s.g.pts; i += 2) {
          X.push((s.m[0] * P[i] + s.m[2] * P[i + 1] + s.m[4] - vb[0]) / cell);
          Y.push((s.m[1] * P[i] + s.m[3] * P[i + 1] + s.m[5] - vb[1]) / cell);
        }
        const q = X.length;
        let sg = 0,
          ok = q > 2,
          turn = 0;
        for (let i = 0; i < q && ok; i++) {
          const j = (i + 1) % q,
            k = (i + 2) % q,
            z = (X[j] - X[i]) * (Y[k] - Y[j]) - (Y[j] - Y[i]) * (X[k] - X[j]);
          if (z) {
            if (sg && Math.sign(z) !== sg) ok = false;
            sg = Math.sign(z);
            turn += Math.atan2(z, (X[j] - X[i]) * (X[k] - X[j]) + (Y[j] - Y[i]) * (Y[k] - Y[j]));
          }
        }
        if (!ok || Math.abs(turn) > 6.4) continue;
        const span = (y: number): [number, number] => {
          let a = 1e9,
            b = -1e9;
          for (let i = 0; i < q; i++) {
            const j = (i + 1) % q,
              u = Y[i],
              v = Y[j];
            if ((u <= y && v >= y) || (v <= y && u >= y)) {
              const x = u === v ? X[i] : X[i] + ((X[j] - X[i]) * (y - u)) / (v - u);
              a = Math.min(a, x, u === v ? X[j] : x);
              b = Math.max(b, x, u === v ? X[j] : x);
            }
          }
          return [a, b];
        };
        const lo = Math.max(0, Math.ceil(Math.min(...Y))),
          hi = Math.min(GH, Math.floor(Math.max(...Y)));
        if (hi <= lo) continue;
        let u = span(lo);
        for (let y = lo; y < hi; y++) {
          const v = span(y + 1);
          fill(y, Math.ceil(Math.max(u[0], v[0])), Math.floor(Math.min(u[1], v[1])) - 1);
          u = v;
        }
      }
    }
    return out.reverse();
  }

  // ── Lines ────────────────────────────────────────────────────────────────────────────────────────────────
  /** Marks the points of X, Y that stay. No line moves further than col + tol. */
  function thin(
    X: Float64Array,
    Y: Float64Array,
    n: number,
    col: number,
    tol: number,
    miter: { w: number; ml: number } | null,
  ): Uint8Array {
    const K = new Uint8Array(n);
    if (n < 3) return K.fill(1);
    K[0] = K[n - 1] = 1;
    if (col > 0) {
      for (let i = 0; i < n;) {
        let xl = X[i],
          xh = xl,
          a = i,
          b = i,
          j = i + 1;
        for (; j < n; j++) {
          const x = X[j];
          if (x < xl) xl = x;
          else if (x > xh) xh = x;
          if (xh - xl > col) break;
          if (Y[j] < Y[a]) a = j;
          if (Y[j] > Y[b]) b = j;
        }
        let yl = Y[i],
          yh = yl,
          c = i,
          d = i,
          k = i + 1;
        for (; k < n; k++) {
          const y = Y[k];
          if (y < yl) yl = y;
          else if (y > yh) yh = y;
          if (yh - yl > col) break;
          if (X[k] < X[c]) c = k;
          if (X[k] > X[d]) d = k;
        }
        if (k > j) {
          a = c;
          b = d;
          j = k;
        }
        if (j - i <= 4) K.fill(1, i, j);
        else K[i] = K[a] = K[b] = K[j - 1] = 1;
        i = j;
      }
    } else K.fill(1);
    if (tol > 0) {
      // From each kept point as far on as one straight line passes every point between within the limit.
      let a = 0,
        last = 0,
        base = 0,
        lo = -Infinity,
        hi = Infinity,
        far = 0,
        any = false;
      for (let i = 1; i < n; i++) {
        if (!K[i]) continue;
        const dx = X[i] - X[a],
          dy = Y[i] - Y[a],
          d = Math.hypot(dx, dy);
        let t = 0,
          ok = d >= far - 1e-12;
        if (any && ok) {
          t = Math.atan2(dy, dx) - base;
          t -= Math.round(t / (2 * Math.PI)) * 2 * Math.PI;
          ok = t >= lo && t <= hi;
        }
        if (!ok) {
          a = last;
          lo = -Infinity;
          hi = Infinity;
          far = 0;
          any = false;
          i = last;
          continue;
        }
        if (last > a) K[last] = 0;
        last = i;
        far = Math.max(far, d);
        if (d > tol) {
          if (!any) {
            base = Math.atan2(dy, dx);
            any = true;
            t = 0;
          }
          const w = Math.asin(tol / d);
          lo = Math.max(lo, t - w);
          hi = Math.min(hi, t + w);
        }
      }
      K[n - 1] = 1;
    }
    if (miter) {
      // A pointed corner reaches past its point. It keeps its neighbours, so that the tip stays as long as it was.
      const w = miter.w / 2,
        tip = (p: number, i: number, q: number) => {
          const ax = X[p] - X[i],
            ay = Y[p] - Y[i],
            bx = X[q] - X[i],
            by = Y[q] - Y[i],
            l = Math.hypot(ax, ay) * Math.hypot(bx, by);
          if (!l) return w;
          const s = Math.sqrt(Math.max(0, (1 - (ax * bx + ay * by) / l) / 2));
          return s * miter.ml >= 1 ? w / s : w;
        }; // The same for a pointed corner on a point that went, where its tip shows beyond the points that stay.
      const slack = (col + tol) * 0.6;
      for (let a = 0, b: number; a < n - 1; a = b) {
        b = a + 1;
        while (!K[b]) b++;
        let far = w + slack,
          who = -1;
        const dx = X[b] - X[a],
          dy = Y[b] - Y[a],
          L = dx * dx + dy * dy;
        for (let i = a + 1; i < b; i++) {
          const l = tip(i - 1, i, i + 1);
          if (l <= w + slack) continue;
          let ux = X[i] - X[i - 1],
            uy = Y[i] - Y[i - 1],
            vx = X[i] - X[i + 1],
            vy = Y[i] - Y[i + 1];
          const u = Math.hypot(ux, uy),
            v = Math.hypot(vx, vy);
          ux = ux / u + vx / v;
          uy = uy / u + vy / v;
          const z = Math.hypot(ux, uy);
          if (!z) continue;
          const tx = X[i] + (ux / z) * l - X[a],
            ty = Y[i] + (uy / z) * l - Y[a],
            k = L ? Math.max(0, Math.min(1, (tx * dx + ty * dy) / L)) : 0,
            d = Math.hypot(tx - k * dx, ty - k * dy);
          if (d > far) {
            far = d;
            who = i;
          }
        }
        // The longest goes back in, and what is left before it is looked at again.
        if (who > 0) {
          K[who - 1] = K[who] = K[who + 1] = 1;
          b = a;
        }
      }
      // Whether a corner is pointed or cut off hangs on its angle. Where rounding would change that, the corner is written more finely (2).
      // Points that come back make corners of their own, so this goes on until nothing changes.
      const RX = new Float64Array(n),
        RY = new Float64Array(n),
        at = (i: number) => {
          const f = K[i] === 2 ? Q / 1000 : Q;
          RX[i] = Math.round(X[i] / f) * f;
          RY[i] = Math.round(Y[i] / f) * f;
        };
      for (let i = 0; i < n; i++) if (K[i]) at(i);
      const rough = (p: number, i: number, q: number) => {
        const ax = RX[p] - RX[i],
          ay = RY[p] - RY[i],
          bx = RX[q] - RX[i],
          by = RY[q] - RY[i],
          l = Math.hypot(ax, ay) * Math.hypot(bx, by);
        if (!l) return -1;
        const s = Math.sqrt(Math.max(0, (1 - (ax * bx + ay * by) / l) / 2));
        return s * miter.ml >= 1 ? w / s : w;
      };
      for (let round = 0, more = true; more && round < 40; round++) {
        more = false;
        let p = 0;
        for (let i = 1; i < n - 1; i++) {
          if (!K[i]) continue;
          let q = i + 1;
          while (!K[q]) q++;
          if (Math.abs(rough(p, i, q) - tip(i - 1, i, i + 1)) > slack)
            for (const k of [i - 1, i, i + 1])
              if (K[k] !== 2) {
                K[k] = 2;
                at(k);
                more = true;
              }
          p = i;
        }
      }
    }
    return K;
  }
  const chunk: string[] = [];
  let px = 0,
    py = 0,
    mode = '';
  const start = () => {
      chunk.length = 0;
      px = py = 0;
      mode = '';
    },
    two = (a: string, b: string) => (b[0] === '-' || (b[0] === '.' && a.includes('.')) ? a + b : `${a} ${b}`),
    str = (v: number, fine: boolean) => (fine || !Number.isInteger(v) ? num(v, 3) : String(v || 0));
  const go = (c: string, x: number, y: number, fine: boolean) => {
    const u = str(x - px, fine),
      v = str(y - py, fine);
    if (c === 'l' && v === '0') {
      chunk.push(mode === 'h' && u[0] === '-' ? u : mode === 'h' ? ` ${u}` : `h${u}`);
      mode = 'h';
    } else if (c === 'l' && u === '0') {
      chunk.push(mode === 'v' && v[0] === '-' ? v : mode === 'v' ? ` ${v}` : `v${v}`);
      mode = 'v';
    } else {
      const s = two(u, v);
      chunk.push(c === 'm' ? `m${s}` : mode === 'l' ? (s[0] === '-' ? s : ` ${s}`) : `l${s}`);
      mode = 'l';
    }
    px = x;
    py = y;
    rep.pointsAfter++;
  };
  const tails = new Map<string, { x: number; y: number; s: string; ex: number; ey: number; n: number }>();
  /** Adds one shape to the path being written, in steps of the grid. `fine` keeps a hundred times finer steps for slivers. */
  function draw(s: Shape, fine: boolean) {
    const { g, m, p } = s,
      f = fine ? 100 : 1,
      q = (v: number) => Math.round((v / Q) * f) / f;
    if (g.shared && g.pts <= 200 && !g.circle) {
      // The same marker or letter over and over: its outline is worked out once.
      const k = `${g.id}|${m[0]} ${m[1]} ${m[2]} ${m[3]}|${fine}|${p.stroke === 'none'}`;
      let t = tails.get(k);
      const x0 = m[0] * P[g.pt] + m[2] * P[g.pt + 1],
        y0 = m[1] * P[g.pt] + m[3] * P[g.pt + 1];
      if (!t) {
        const keepC = chunk.splice(0),
          a = px,
          b = py,
          c = mode,
          n = rep.pointsAfter;
        px = py = 0;
        mode = '';
        one({ ...s, m: [m[0], m[1], m[2], m[3], -x0, -y0] }, fine, q);
        chunk[0] = '';
        t = { x: x0, y: y0, s: chunk.join(''), ex: px, ey: py, n: rep.pointsAfter - n };
        tails.set(k, t);
        chunk.length = 0;
        for (const z of keepC) chunk.push(z);
        px = a;
        py = b;
        mode = c;
        rep.pointsAfter = n;
      }
      go('m', q(x0 + m[4]), q(y0 + m[5]), fine);
      chunk.push(t.s);
      px += t.ex;
      py += t.ey;
      mode = 'z';
      rep.pointsAfter += t.n - 1;
      return;
    }
    one(s, fine, q);
  }
  function one(s: Shape, fine: boolean, q: (v: number) => number) {
    const { g, m, p } = s,
      stroked = p.stroke !== 'none',
      solid = p.fill !== 'none',
      dash = p.dash.length > 0;
    if (g.circle && even(m) && !dash) {
      const [a, b, r0] = g.circle,
        r = str(q(r0 * even(m)), fine),
        d = 2 * Number(r);
      go('m', q(m[0] * a + m[2] * b + m[4]) - Number(r), q(m[1] * a + m[3] * b + m[5]), fine);
      chunk.push(`a${r} ${r} 0 1 0 ${str(d, fine)} 0 ${r} ${r} 0 1 0-${str(d, fine)} 0z`);
      mode = 'z';
      rep.pointsAfter += 2;
      return;
    }
    let i = g.pt,
      k = g.op;
    const end = g.op + g.ops;
    const tx = (j: number) => m[0] * P[j] + m[2] * P[j + 1] + m[4],
      ty = (j: number) => m[1] * P[j] + m[3] * P[j + 1] + m[5];
    let sx = 0,
      sy = 0;
    const part = solid ? 0.25 : 1,
      miter = stroked && p.join === 'miter' ? { w: p.sw * even(m), ml: p.ml } : null;
    while (k < end) {
      const c = O[k];
      if (c === 2) {
        const a = q(tx(i)),
          b = q(ty(i)),
          d = q(tx(i + 2)),
          e = q(ty(i + 2)),
          x = q(tx(i + 4)),
          y = q(ty(i + 4));
        const n = [a - px, b - py, d - px, e - py, x - px, y - py].map((v) => str(v, fine));
        let r = n[0];
        for (let z = 1; z < 6; z++) r += n[z][0] === '-' ? n[z] : ` ${n[z]}`;
        chunk.push(`c${r}`);
        mode = 'c';
        px = x;
        py = y;
        i += 6;
        k++;
        rep.pointsAfter += 3;
        continue;
      }
      if (c === 3) {
        chunk.push('z');
        mode = 'z';
        px = sx;
        py = sy;
        k++;
        continue;
      }
      // A run of straight pieces.
      let e = k + 1;
      while (e < end && O[e] === 1) e++;
      const first = c === 0,
        n = e - k,
        off = first ? 0 : 1;
      let N = n + off;
      let X = new Float64Array(N),
        Y = new Float64Array(N);
      if (off) {
        X[0] = px * Q;
        Y[0] = py * Q;
      }
      for (let j = 0; j < n; j++) {
        X[j + off] = tx(i + 2 * j);
        Y[j + off] = ty(i + 2 * j);
      }
      if (miter && N > 2) {
        let u = 1;
        for (let j = 1; j < N; j++)
          if (X[j] !== X[u - 1] || Y[j] !== Y[u - 1]) {
            X[u] = X[j];
            Y[u++] = Y[j];
          }
        if (u > 1 && u < N) {
          N = u;
          X = X.subarray(0, u);
          Y = Y.subarray(0, u);
        }
      }
      const K =
        N < 3 || fine ? null : thin(X, Y, N, dash ? 0 : 0.55 * eps * part, dash ? Q / 20 : 0.25 * eps * part, miter);
      if (K && dash) for (let j = 0; j < N; j++) if (K[j]) K[j] = 2;
      i += 2 * n;
      k = e;
      const alone = N === 1 || (first && (k >= end || O[k] === 0) && !solid);
      for (let j = off; j < N; j++) {
        if (K && !K[j]) continue;
        const f = K && K[j] === 2,
          x = f ? Math.round((X[j] / Q) * 1000) / 1000 : q(X[j]),
          y = f ? Math.round((Y[j] / Q) * 1000) / 1000 : q(Y[j]);
        if (first && j === 0) {
          go('m', x, y, fine);
          sx = x;
          sy = y;
        } else if (x !== px || y !== py || (alone && N === 2)) go('l', x, y, fine);
      }
    }
  }
  /** Filled shapes so thin that the grid could swallow them. */
  function sliver(s: Shape): boolean {
    const { g, m } = s;
    if (s.p.fill === 'none' || g.circle || g.pts > 128) return false;
    const lim = 4 * Q;
    if (s.box[2] - s.box[0] - 2 * s.pad < lim || s.box[3] - s.box[1] - 2 * s.pad < lim) return true;
    if (g.curved || g.subs !== 1) return false;
    let A = 0,
      L = 0;
    const n = g.pts / 2;
    for (let i = 0; i < n; i++) {
      const a = g.pt + 2 * i,
        b = g.pt + 2 * ((i + 1) % n);
      A += P[a] * P[b + 1] - P[b] * P[a + 1];
      L += Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]);
    }
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    return L > 0 && (Math.abs(A) / L) * k < lim;
  }

  // ── Meshes ───────────────────────────────────────────────────────────────────────────────────────────────
  /** Cells that tile a surface without overlapping: one outline for each colour, then every edge once. */
  function mesh(run: Shape[]): string | null {
    const p0 = run[0].p,
      edged = p0.stroke !== 'none',
      self = edged && p0.stroke === p0.fill;
    const ids = new Map<number, number>(),
      VX: number[] = [],
      VY: number[] = [];
    const at = (x: number, y: number) => {
      const k = (x + 1e7) * 4e7 + (y + 1e7);
      let v = ids.get(k);
      if (v === undefined) {
        v = VX.length;
        ids.set(k, v);
        VX.push(x);
        VY.push(y);
      }
      return v;
    };
    const cellsOf: number[][] = [];
    let need = 0;
    for (const s of run) {
      const v: number[] = [];
      let A = 0;
      for (let i = s.g.pt; i < s.g.pt + s.g.pts; i += 2) {
        const k = at(
          Math.round((s.m[0] * P[i] + s.m[2] * P[i + 1] + s.m[4]) / Q),
          Math.round((s.m[1] * P[i] + s.m[3] * P[i + 1] + s.m[5]) / Q),
        );
        if (k !== v[v.length - 1] && k !== v[0]) v.push(k);
      }
      for (let i = 0; i < v.length; i++) {
        const j = v[(i + 1) % v.length];
        A += VX[v[i]] * VY[j] - VX[j] * VY[v[i]];
      }
      if (A < 0) v.reverse();
      if (!A) {
        if (!edged) return null;
        v.length = v.length > 1 ? v.length : 0;
      }
      cellsOf.push(v);
      need += Math.abs(A) / 2;
    }
    // Do they overlap? Each spot of a fine grid may lie in one cell only.
    let bx = 1e99,
      by = 1e99,
      cx = -1e99,
      cy = -1e99;
    for (let i = 0; i < VX.length; i++) {
      bx = Math.min(bx, VX[i]);
      cx = Math.max(cx, VX[i]);
      by = Math.min(by, VY[i]);
      cy = Math.max(cy, VY[i]);
    }
    const step = Math.max(1, Math.sqrt(((cx - bx) * (cy - by)) / 6e7), Math.min(Math.sqrt(need / run.length) / 6, 1e9)),
      W = Math.ceil((cx - bx) / step) + 1,
      H = Math.ceil((cy - by) / step) + 1;
    if (W * H > 1e8) return null;
    const S = new Uint8Array(W * H);
    let twice = 0;
    for (const v of cellsOf) {
      const n = v.length;
      if (n < 3) continue;
      let lo = 1e99,
        hi = -1e99;
      for (const k of v) {
        lo = Math.min(lo, VY[k]);
        hi = Math.max(hi, VY[k]);
      }
      for (let y = Math.ceil((lo - by) / step - 0.5); ; y++) {
        const Yy = by + (y + 0.5) * step;
        if (Yy >= hi || y >= H) break;
        if (y < 0) continue;
        const xs: number[] = [];
        for (let i = 0; i < n; i++) {
          const a = v[i],
            b = v[(i + 1) % n];
          if (VY[a] <= Yy !== VY[b] <= Yy) {
            const [u, w] = VY[a] < VY[b] ? [a, b] : [b, a];
            xs.push(VX[u] + ((VX[w] - VX[u]) * (Yy - VY[u])) / (VY[w] - VY[u]));
          }
        }
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2)
          for (let x = Math.ceil((xs[i] - bx) / step - 0.5), e = (xs[i + 1] - bx) / step - 0.5; x < e; x++) {
            const c = y * W + x;
            if (S[c]) twice++;
            S[c] = 1;
          }
      }
    }
    if (twice) return null;
    const N = VX.length,
      straight = (a: number, b: number, c: number) =>
        (VX[b] - VX[a]) * (VY[c] - VY[b]) === (VY[b] - VY[a]) * (VX[c] - VX[b]) &&
        (VX[b] - VX[a]) * (VX[c] - VX[b]) + (VY[b] - VY[a]) * (VY[c] - VY[b]) > 0;
    const line = (v: number[], close: boolean) => {
      let n = v.length;
      const u: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = u.length ? u[u.length - 1] : close ? v[n - 1] : -1,
          c = i + 1 < n ? v[i + 1] : close ? v[0] : -1;
        if (a >= 0 && c >= 0 && straight(a, v[i], c)) continue;
        u.push(v[i]);
      }
      n = u.length;
      u.forEach((k, i) => go(i ? 'l' : 'm', VX[k], VY[k], false));
      if (close) {
        chunk.push('z');
        mode = 'z';
        px = VX[u[0]];
        py = VY[u[0]];
      }
    };
    const by1 = new Map<string, number[]>();
    run.forEach((s, i) => {
      const l = by1.get(s.p.fill);
      if (l) l.push(i);
      else by1.set(s.p.fill, [i]);
    });
    let xml = '';
    for (const [fill, list] of by1) {
      const E = new Set<number>();
      let plain = list.length === 1 || self;
      if (!plain)
        for (const i of list) {
          const v = cellsOf[i];
          if (v.length < 3) continue;
          for (let j = 0; j < v.length; j++) {
            const a = v[j],
              b = v[(j + 1) % v.length];
            if (!E.delete(b * N + a)) {
              if (E.has(a * N + b)) plain = true;
              E.add(a * N + b);
            }
          }
        }
      start();
      if (plain) {
        for (const i of list) if (cellsOf[i].length > 2) line(cellsOf[i], true);
      } else {
        const out = new Map<number, number[]>();
        for (const e of E) {
          const a = Math.floor(e / N),
            l = out.get(a);
          if (l) l.push(e % N);
          else out.set(a, [e % N]);
        }
        for (const [a] of out)
          while (out.get(a)?.length) {
            const loop = [a];
            let b = out.get(a)!.pop()!;
            while (b !== a) {
              loop.push(b);
              b = out.get(b)!.pop()!;
            }
            line(loop, true);
          }
      }
      if (chunk.length) {
        rep.partsAfter++;
        xml += `<path fill="${short(fill)}"${self || !edged ? ` stroke="${short(fill)}"` : ''} d="${chunk.join('')}"/>`;
      }
    }
    if (self) xml = `<g${strokeAttrs(p0, 1, true)}>${xml}</g>`;
    // Viewers let the paper shine through between cells that touch. A quarter of a dot of overlap closes the gaps.
    else if (!edged) xml = `<g stroke-width="${num(eps / Q, 2)}" stroke-linejoin="round">${xml}</g>`;
    else if (edged) {
      // A line thinner than a dot looked darker where two cells drew it, by about half. Drawn once, it is widened to match.
      const f = p0.sw / 2 / eps,
        thinLine = f < 1 ? { ...p0, sw: p0.sw * (1.5 - 0.5 * f) } : p0;
      const seen = new Set<number>(),
        to = new Map<number, number[]>();
      for (const v of cellsOf)
        for (let j = 0; j < v.length; j++) {
          const a = v[j],
            b = v[(j + 1) % v.length],
            k = a < b ? a * N + b : b * N + a;
          if (a === b || seen.has(k)) continue;
          seen.add(k);
          for (const [x, y] of [
            [a, b],
            [b, a],
          ]) {
            const l = to.get(x);
            if (l) l.push(y);
            else to.set(x, [y]);
          }
        }
      const take = (a: number, b: number) => {
        for (const [x, y] of [
          [a, b],
          [b, a],
        ]) {
          const l = to.get(x)!;
          l.splice(l.indexOf(y), 1);
        }
      };
      const onward = (a: number, b: number) => {
        const l = to.get(b)!;
        if (!l.length) return -1;
        let best = -1,
          sc = -2;
        const ux = VX[b] - VX[a],
          uy = VY[b] - VY[a],
          ul = Math.hypot(ux, uy);
        for (const c of l) {
          const wx = VX[c] - VX[b],
            wy = VY[c] - VY[b],
            z = (ux * wx + uy * wy) / (ul * Math.hypot(wx, wy));
          if (z > sc) {
            sc = z;
            best = c;
          }
        }
        return p0.join === 'miter' && sc < 0.5 ? -1 : best;
      };
      start();
      for (const [a, l] of to)
        while (l.length) {
          const chain = [a];
          let x = a,
            y = l[0];
          for (;;) {
            take(x, y);
            chain.push(y);
            const z = onward(x, y);
            if (z < 0) break;
            x = y;
            y = z;
          }
          line(chain, false);
        }
      rep.partsAfter++;
      xml += `<path fill="none"${strokeAttrs(thinLine, 1)} d="${chunk.join('')}"/>`;
    }
    rep.meshCells += run.length;
    return xml;
  }
  function strokeAttrs(p: Paint, k: number, noColour = false) {
    const w = (v: number) => num((v * k) / Q, 3);
    return `${noColour ? '' : ` stroke="${short(p.stroke)}"`} stroke-width="${w(p.sw)}"${p.so < 1 ? ` stroke-opacity="${num(p.so, 4)}"` : ''}${p.cap !== 'butt' ? ` stroke-linecap="${p.cap}"` : ''}${p.join !== 'miter' ? ` stroke-linejoin="${p.join}"` : ''}${p.join === 'miter' && p.ml !== 4 ? ` stroke-miterlimit="${p.ml}"` : ''}${p.dash.length ? ` stroke-dasharray="${p.dash.map(w).join(' ')}"${p.off ? ` stroke-dashoffset="${w(p.off)}"` : ''}` : ''}`;
  }

  // ── Joining and writing ──────────────────────────────────────────────────────────────────────────────────
  type Batch = {
    clip: Clip;
    head: string;
    items: Leaf[];
    kind: 'path' | 'dot' | 'text' | 'raw';
    fine: boolean;
    r: number;
    raw: string;
  };
  const C = 3,
    CW = Math.ceil(GW / C),
    CH = Math.ceil(GH / C),
    BIG = 1 << 19;
  let T: Int32Array | null = null;
  const coarse = (b: Box) => cells(b).map((v) => Math.floor(v / C)) as Box;
  function write(list: Leaf[]): string {
    list = unhide(list);
    const B: Batch[] = [],
      byKey = new Map<string, number[]>();
    const grid = T ?? new Int32Array(CW * CH);
    T = null;
    grid.fill(-1);
    let floor = -1,
      work = 0;
    const under = (b: Box | null): number => {
      if (!b) return B.length - 1;
      const [x0, y0, x1, y1] = coarse(b);
      const n = (x1 - x0 + 1) * (y1 - y0 + 1);
      let t = floor;
      if (x1 < x0 || y1 < y0) return t;
      if (n > BIG || work > 4e9) return B.length - 1;
      work += n;
      for (let y = y0; y <= y1; y++)
        for (let i = y * CW + x0, e = y * CW + x1; i <= e; i++) if (grid[i] > t) t = grid[i];
      return t;
    };
    const mark = (b: Box | null, v: number) => {
      if (b) {
        const [x0, y0, x1, y1] = coarse(b),
          n = (x1 - x0 + 1) * (y1 - y0 + 1);
        if (x1 < x0 || y1 < y0) return;
        if (n <= BIG && work <= 4e9) {
          for (let y = y0; y <= y1; y++)
            for (let i = y * CW + x0, e = y * CW + x1; i <= e; i++) if (grid[i] < v) grid[i] = v;
          return;
        }
      }
      floor = Math.max(floor, v);
    };
    const put = (key: string, over: boolean, box: Box | null, make: () => Batch, leaf: Leaf | null) => {
      const t = under(box),
        l = key ? byKey.get(key) : undefined;
      let b = -1;
      if (l) {
        let a = 0,
          z = l.length;
        while (a < z) {
          const h = (a + z) >> 1;
          if (l[h] > t || (over && l[h] === t)) z = h;
          else a = h + 1;
        }
        if (a < l.length) b = l[a];
      }
      if (b < 0) {
        b = B.length;
        B.push(make());
        if (key) {
          if (l) l.push(b);
          else byKey.set(key, [b]);
        }
      } else rep.joined++;
      if (leaf) B[b].items.push(leaf);
      mark(box, b);
    };
    const cellLike = (s: Leaf): s is Shape =>
      s.k === 0 &&
      s.op === 1 &&
      s.p.fill !== 'none' &&
      s.p.fo === 1 &&
      s.g.subs === 1 &&
      !s.g.curved &&
      s.g.pts >= 6 &&
      s.g.pts <= 16 &&
      (s.p.stroke === 'none' || (s.g.closed && s.p.so === 1 && !s.p.dash.length));
    const edge = (s: Shape) =>
      `${s.p.stroke === 'none' ? '' : `${s.p.stroke === s.p.fill ? 'self' : s.p.stroke} ${s.p.sw * even(s.m)} ${s.p.join} ${s.p.cap}`}|${s.p.sr}|${s.clip.key}`;
    for (let i = 0; i < list.length;) {
      const s = list[i];
      if (cellLike(s)) {
        const k = edge(s);
        let j = i + 1;
        for (let c: Leaf; j < list.length && cellLike((c = list[j])) && edge(c) === k;) j++;
        if (j - i >= 200 && (!k.startsWith('self') || (s.p.sw * even(s.m)) / 2 <= eps)) {
          const run = list.slice(i, j) as Shape[],
            k0 = even(s.m) || 1;
          run[0] = { ...s, p: { ...s.p, sw: s.p.sw * k0 } };
          const xml = mesh(run);
          if (xml) {
            const box: Box = [1e99, 1e99, -1e99, -1e99];
            for (const c of run) {
              box[0] = Math.min(box[0], c.box[0]);
              box[1] = Math.min(box[1], c.box[1]);
              box[2] = Math.max(box[2], c.box[2]);
              box[3] = Math.max(box[3], c.box[3]);
            }
            put(
              '',
              false,
              box,
              () => ({
                clip: s.clip,
                head: s.p.sr === 'auto' ? '' : ` shape-rendering="${s.p.sr}"`,
                items: [],
                kind: 'raw',
                fine: false,
                r: 0,
                raw: xml,
              }),
              null,
            );
            i = j;
            continue;
          }
          for (; i < j; i++) shape(list[i] as Shape);
          continue;
        }
      }
      if (s.k === 0) shape(s);
      else if (s.k === 1)
        put(
          `t${s.st.id}|${s.m.join(' ')}|${s.clip.key}`,
          true,
          s.box,
          () => ({ clip: s.clip, head: '', items: [], kind: 'text', fine: false, r: 0, raw: '' }),
          s,
        );
      else
        put(
          '',
          false,
          s.box,
          () => ({ clip: NOCLIP, head: '', items: [], kind: 'raw', fine: true, r: 0, raw: s.xml }),
          null,
        );
      i++;
    }
    function shape(s: Shape) {
      const p = s.p,
        r = dotted(s);
      if (r) {
        const a = p.fo;
        put(
          `d${p.fill}|${a}|${r.toPrecision(5)}|${p.sr}|${s.clip.key}`,
          a === 1,
          s.box,
          () => ({
            clip: s.clip,
            head: ` fill="none" stroke="${short(p.fill)}" stroke-width="${num((2 * r) / Q, 2)}" stroke-linecap="round"${a < 1 ? ` stroke-opacity="${num(a, 4)}"` : ''}`,
            items: [],
            kind: 'dot',
            fine: false,
            r,
            raw: '',
          }),
          s,
        );
        return;
      }
      const k = even(s.m) || 1,
        stroked = p.stroke !== 'none',
        solid = p.fill !== 'none',
        fine = sliver(s);
      let sign = '';
      let over = !solid !== !stroked && (solid ? p.fo : p.so) === 1 && s.op === 1;
      if (over && solid) {
        if (s.g.subs !== 1 || p.rule !== 'nonzero') over = false;
        else {
          let A = 0;
          const n = s.g.pts / 2;
          for (let i = 0; i < n; i++) {
            const a = s.g.pt + 2 * i,
              b = s.g.pt + 2 * ((i + 1) % n);
            A += P[a] * P[b + 1] - P[b] * P[a + 1];
          }
          sign = A * (s.m[0] * s.m[3] - s.m[1] * s.m[2]) < 0 ? '-' : '+';
        }
      }
      put(
        `p${p.key}|${stroked ? (p.sw * k).toPrecision(6) : ''}|${p.dash.length ? k : ''}|${s.op}|${fine}|${sign}|${s.clip.key}`,
        over,
        s.box,
        () => ({
          clip: s.clip,
          head: `${solid ? (p.fill === '#000000' ? '' : ` fill="${short(p.fill)}"`) : ' fill="none"'}${solid && p.fo < 1 ? ` fill-opacity="${num(p.fo, 4)}"` : ''}${solid && p.rule !== 'nonzero' ? ` fill-rule="${p.rule}"` : ''}${stroked ? strokeAttrs(p, k) : ''}${s.op < 1 ? ` opacity="${num(s.op, 4)}"` : ''}${p.sr !== 'auto' ? ` shape-rendering="${p.sr}"` : ''}`,
          items: [],
          kind: 'path',
          fine,
          r: 0,
          raw: '',
        }),
        s,
      );
    }
    T = grid;
    // Neighbours that share a clip share its group. Plain drawing goes in one group on the fine grid.
    const out: string[] = [];
    const G = `<g transform="scale(${num(Q, 9)})">`;
    let open: Clip | null = null,
      close = '';
    const shut = () => {
      if (open) out.push(close);
      open = null;
    };
    for (const b of B) {
      if (b.kind === 'text') {
        shut();
        const f = b.items[0] as Extract<Leaf, { k: 1 }>,
          st =
            styleAttrs(f.st, (k) => !/^marker|^clip|^shape|^image/.test(k)).replace(/ stroke-[\w-]+="[^"]*"/g, (x) =>
              f.st.p.stroke === 'none' && !f.text.includes('<') ? '' : x,
            ) + (/<[^>]+currentcolor/i.test(f.text) ? tint(f.st) : '');
        const many = b.items.length > 1;
        let body = '';
        for (const t of b.items as (typeof f)[]) {
          rep.partsAfter++;
          body += `<text${many ? '' : `${st}${f.m.every((v, i) => Math.abs(v - I[i]) < 1e-9) ? '' : ` transform="${mtx(f.clip.list.length ? mul(inv(f.clip.list[f.clip.list.length - 1].m), f.m) : f.m)}"`}`}${t.xy}>${t.text}</text>`;
        }
        out.push(
          many
            ? wrap(b.clip, f.m, body, st)
            : wrap(b.clip, b.clip.list.length ? b.clip.list[b.clip.list.length - 1].m : I, body),
        );
        continue;
      }
      if (b.kind === 'raw' && b.fine) {
        shut();
        rep.partsAfter++;
        out.push(b.raw);
        continue;
      }
      if (open !== b.clip) {
        shut();
        const w = wrap(b.clip, I, '\u0000', ' '),
          i = w.indexOf('\u0000');
        out.push(w.slice(0, i).replace(/<g >/, '').replace(/ >/, '>'), G);
        close = `</g>${w.slice(i + 1).replace(/^<\/g>/, (x) => (/<g >/.test(w) ? '' : x))}`;
        open = b.clip;
      }
      if (b.kind === 'raw') {
        out.push(b.head ? `<g${b.head}>${b.raw}</g>` : b.raw);
        continue;
      }
      start();
      if (b.kind === 'dot')
        for (const s of b.items as Shape[]) {
          const c = s.g.circle!;
          go(
            'm',
            Math.round((s.m[0] * c[0] + s.m[2] * c[1] + s.m[4]) / Q),
            Math.round((s.m[1] * c[0] + s.m[3] * c[1] + s.m[5]) / Q),
            false,
          );
          chunk.push('h1');
          px++;
          mode = 'z';
        }
      else for (const s of b.items as Shape[]) draw(s, b.fine);
      rep.partsAfter++;
      out.push(`<path${b.head} d="${chunk.join('')}"/>\n`);
    }
    shut();
    return out.join('');
  }

  const base = intern({ ...INHERIT, color: '#000' });
  const leaves: Leaf[] = [];
  const top: Tag = { ...root, a: { ...root.a } };
  delete top.a.transform;
  children(top, { m: I, st: styled(base, 'svg', root.a).st, clip: NOCLIP, out: leaves, deep: 0 });
  if (!rep.parts) bad('nothing is drawn in it');
  let body = write(leaves);
  // Definitions that are still used, and what they use themselves.
  const need = new Map<string, string>();
  const collect = (s: string) => {
    for (const m of s.matchAll(/(?:url\(\s*(?:&quot;|['"])?|href=["'])#([^'")&]+)/g))
      if (!need.has(m[1])) {
        const at = byId(m[1]);
        if (at < 0) continue;
        need.set(m[1], '');
        const x = verbatim(at);
        need.set(m[1], x);
        collect(x);
      }
  };
  collect(body.length > 5e6 && !/url\(|href=/.test(body) ? '' : body);
  if (need.size)
    body = `<defs>${[...need]
      .filter(([, x]) => x)
      .map(([, x]) => x)
      .join('')}</defs>${body}`;
  let head = '<svg xmlns="http://www.w3.org/2000/svg"';
  for (const k in root.a)
    if (
      (k.startsWith('xmlns:') && body.includes(`${k.slice(6)}:`)) ||
      /^(width|height|viewBox|preserveAspectRatio|overflow)$/.test(k)
    )
      head += ` ${k}="${root.a[k]}"`;
  const bg = decls(unesc(root.a.style ?? ''))
    .filter(([k]) => /^(background(-color)?|width|height)$/.test(k))
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  if (bg) head += ` style="${esc(bg)}"`;
  const svg = `${head}>${body}</svg>\n`;
  rep.after = svg.length;
  if (rep.images) note(`${rep.images} embedded picture(s) kept as they are`);
  return { svg, report: rep };
}
