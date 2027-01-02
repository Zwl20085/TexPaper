import { letter, tidyRows } from '../model/figures';
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import { schema, newId, type Change, type FigImage } from '../model/schema';
import { accents, commandChars, fromGreekKeys, mathChars } from './chars';
import { citesAt, citeText, computeNumbering, refText } from '../model/numbering';
import { groupRow, makeNomen, symbolRow } from '../model/nomen';
import { BOOK, DEFAULT_LAYOUT, slim, splitJournal, type Layout } from '../model/layout';

const N = schema.nodes,
  M = schema.marks;

/** Reads `{…}` starting at i (must be '{'); returns [content, index after]. */
function group(s: string, i: number, open = '{', close = '}'): [string, number] {
  let d = 0;
  const start = i;
  for (; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (open !== '{' && s[i] === '{') {
      i = group(s, i)[1] - 1;
      continue;
    }
    if (s[i] === open) d++;
    else if (s[i] === close && --d === 0) return [s.slice(start + 1, i), i + 1];
  }
  return [s.slice(start + 1), s.length];
}
const skip = (s: string, i: number) => {
  while (/\s/.test(s[i] ?? '')) i++;
  return i;
};
function arg(s: string, i: number): [string, number] {
  i = skip(s, i);
  if (s[i] === '{') return group(s, i);
  if (s[i] === '\\') {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i))!;
    return [m[0], i + m[0].length];
  }
  return [s[i] ?? '', i + 1];
}
function opt(s: string, i: number): [string | null, number] {
  const j = skip(s, i);
  return s[j] === '[' ? group(s, j, '[', ']') : [null, i];
}
/** A note of our own behind a picture outlives the other comments: it names the picture that this one is the negative of. */
const NEGATIVE = /(\\includegraphics[^%\n]*\})% inverted from (\S+)$/gm;
export function stripComments(s: string): string {
  return s
    .replace(NEGATIVE, '$1\\invertedfrom{$2}%')
    .split('\n')
    .map((l) => {
      const m = /(^|[^\\])((?:\\\\)*)%/.exec(l);
      if (!m) return l;
      const cut = m.index + m[1].length + m[2].length;
      return cut === 0 || !l.slice(0, cut).trim() ? '\u0000' : l.slice(0, cut) + '\u0001';
    })
    .join('\n')
    .replace(/\u0000\n?/g, '')
    .replace(/\u0001(?=\n[ \t]*\n)/g, '')
    .replace(/\u0001\n[ \t]*/g, '')
    .replace(/\u0001/g, '');
}

const NAMED: Record<string, string> = {
  red: 'FF0000',
  green: '00FF00',
  cyan: '00FFFF',
  magenta: 'FF00FF',
  yellow: 'FFFF00',
  orange: 'FF8000',
  purple: 'BF0040',
  brown: 'BF8040',
  teal: '008080',
  violet: '800080',
  gray: '808080',
  darkgray: '404040',
  lightgray: 'BFBFBF',
  olive: '808000',
  pink: 'FFBFBF',
  lime: 'BFFF00',
};
/** The mark for a colour, or null for black. Blue is the mark for revised text. */
function colorMark(mode: string | null, col: string): Mark | null {
  let hex = NAMED[col.trim()] ?? '';
  const v = col.split(',').map(Number);
  if (mode === 'HTML' && /^[0-9a-f]{6}$/i.test(col.trim())) hex = col.trim().toUpperCase();
  else if (mode === 'rgb' || mode === 'RGB')
    hex = v
      .map((x) =>
        Math.round(x * (mode === 'rgb' ? 255 : 1))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase();
  else if (mode === 'gray')
    hex = Math.round(v[0] * 255)
      .toString(16)
      .padStart(2, '0')
      .repeat(3)
      .toUpperCase();
  if (hex === '000000' || col.trim() === 'black') return null;
  return /^[0-9A-F]{6}$/.test(hex) ? M.color.create({ hex }) : M.revised.create();
}
const STYLE: Record<string, () => Mark> = {
  textbf: () => M.strong.create(),
  textit: () => M.em.create(),
  emph: () => M.em.create(),
  textsl: () => M.em.create(),
  IEEEmembership: () => M.em.create(),
  textsf: () => M.sans.create(),
  textsc: () => M.smallcaps.create(),
  uppercase: () => M.allcaps.create(),
  MakeUppercase: () => M.allcaps.create(),
  strike: () => M.strike.create(),
  strikex: () => M.strike.create(),
  sout: () => M.strike.create(),
  st: () => M.strike.create(),
  underline: () => M.underline.create(),
  uline: () => M.underline.create(),
  ul: () => M.underline.create(),
  ulx: () => M.underline.create(),
  textsuperscript: () => M.sup.create(),
  textsubscript: () => M.sub.create(),
  texttt: () => M.code.create(),
};
/** Equation source as the editor keeps it: without the wrappers our own export adds. */
const mathSrc = (s: string) =>
  unalign(
    s
      .trim()
      .replace(/\\mbox\{\\typed\{([^{}]*)\}\}/g, '$1')
      .replace(/\\typed(?:\[\{[^\]]*\}\])?\{([^{}]*)\}/g, '$1'),
  );
/** A paragraph of page breaks and space only: an author's last touch on the layout, kept as it is. */
const LAYOUT =
  /^\s*(?:\\(?:(?:clearpage|cleardoublepage|newpage|vfill|smallskip|medskip|bigskip|balance)(?![a-zA-Z])|(?:pagebreak|nopagebreak)(?:\[\d\])?(?![a-zA-Z])|(?:vspace|enlargethispage)\*?\s*\{[^{}]*\})\s*)+$/;
/** Invisible digits and signs around a number in a decimal column; the editor adds them again. */
const PAD = String.raw`(?:\\phantom\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+`,
  LEADPAD = new RegExp(`^(\\\\textbf\\{)?${PAD}`),
  TAILPAD = new RegExp(`${PAD}(\\}?)$`);
/** A book's keys start with the chapter whose list they are in. */
const bookKey = (k: string) => safeKey(k.trim().replace(/^ch\d+@/, ''));
export const safeKey = (k: string) =>
  k
    .trim()
    .replace(/[\\{}%#~^$&,\s]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ref';
const SWITCH: Record<string, () => Mark> = {
  bf: STYLE.textbf,
  bfseries: STYLE.textbf,
  it: STYLE.textit,
  itshape: STYLE.textit,
  em: STYLE.textit,
  tt: STYLE.texttt,
  ttfamily: STYLE.texttt,
};
const TRANSPARENT = new Set(['mbox', 'hbox', 'textrm', 'textnormal', 'text', 'protect', 'centerline']);
const IGNORED = new Set([
  'centering',
  'noindent',
  'indent',
  'small',
  'footnotesize',
  'scriptsize',
  'normalsize',
  'large',
  'Large',
  'tiny',
  'maketitle',
  'newpage',
  'clearpage',
  'IEEEpeerreviewmaketitle',
  'hfill',
  'hfil',
  'vfill',
  'smallskip',
  'medskip',
  'bigskip',
  'balance',
  'relax',
  'leavevmode',
  'par',
  'rm',
  'normalfont',
  'upshape',
  'mdseries',
  'raggedright',
  'raggedleft',
  'arraybackslash',
  'allowbreak',
  'unskip',
  'ignorespaces',
  'selectfont',
  'sloppy',
  'IEEEQED',
  'suppressfloats',
  'frontmatter',
  'mainmatter',
  'backmatter',
  'tableofcontents',
  'listoffigures',
  'listoftables',
  'aboutauthors',
  'abouttheauthors',
  'printindex',
  'makeindex',
  'break',
  'nobreak',
  '/',
]);
const IGNORED_ARG = new Set([
  'vspace',
  'hspace',
  'vskip',
  'pagestyle',
  'thispagestyle',
  'bibliographystyle',
  'label',
  'pagenumbering',
  'IEEEoverridecommandlockouts',
  'enlargethispage',
  'hyphenation',
]);

export function inlineFromLatex(src: string, marks: readonly Mark[] = []): PMNode[] {
  const out: PMNode[] = [];
  let buf = '',
    cur = marks,
    i = 0,
    brk: Mark | null = null;
  const s = src;
  const flush = () => {
    if (buf) out.push(schema.text(buf, cur));
    buf = '';
  };
  const push = (n: PMNode) => {
    flush();
    out.push(cur.length && n.type !== N.hard_break ? n.mark(cur) : n);
  };
  const sub = (t: string, m: readonly Mark[]) => {
    flush();
    out.push(...inlineFromLatex(t, m));
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '$') {
      const dbl = s[i + 1] === '$';
      const start = i + (dbl ? 2 : 1);
      let j = start;
      j = endMath(s, start);
      push(N.inline_math.create({ latex: mathSrc(s.slice(start, j)) }));
      i = j + (dbl ? 2 : 1);
      continue;
    }
    if (c === '{') {
      const [g, e] = group(s, i);
      sub(g, cur);
      i = e;
      continue;
    }
    if (c === '}') {
      i++;
      continue;
    }
    if (c === '~') {
      buf += '\u00a0';
      i++;
      continue;
    }
    if (c === '`') {
      if (s[i + 1] === '`') {
        buf += '“';
        i += 2;
      } else {
        buf += '‘';
        i++;
      }
      continue;
    }
    if (c === "'") {
      if (s[i + 1] === "'") {
        buf += '”';
        i += 2;
      } else {
        buf += '’';
        i++;
      }
      continue;
    }
    if (c === '-' && s[i + 1] === '-') {
      if (s[i + 2] === '-') {
        buf += '—';
        i += 3;
      } else {
        buf += '–';
        i += 2;
      }
      continue;
    }
    if (/\s/.test(c)) {
      i = skip(s, i);
      buf += ' ';
      continue;
    }
    if (c !== '\\') {
      buf += c;
      i++;
      continue;
    }

    const m = /^\\([a-zA-Z@]+\*?|[\s\S])/.exec(s.slice(i, i + 64));
    if (!m) {
      i++;
      continue;
    }
    const cmd = m[1],
      word = /^[a-zA-Z]/.test(cmd);
    const at = i;
    i += m[0].length;
    if (word) {
      while (s[i] === ' ' || s[i] === '\n') i++;
    }
    const spaced = word && i > at + m[0].length;
    if (cmd === '\\') {
      const [, e] = opt(s, i);
      i = e;
      if (s[i] === '*') i++;
      push(
        brk
          ? N.hard_break.create(null, null, [...cur.filter((m) => m.type !== brk!.type), brk])
          : N.hard_break.create(),
      );
      brk = null;
      i = skip(s, i);
      if (s.startsWith('{}', i)) i += 2;
      continue;
    }
    if (cmd === '(') {
      const e = s.indexOf('\\)', i);
      const end = e < 0 ? s.length : e;
      push(N.inline_math.create({ latex: mathSrc(s.slice(i, end)) }));
      i = end + 2;
      continue;
    }
    if ('{}$&#%_'.includes(cmd)) {
      buf += cmd;
      continue;
    }
    if (cmd === ',' || cmd === ';' || cmd === ':') {
      buf += '\u2009';
      continue;
    }
    if (cmd === ' ' || cmd === '\n') {
      buf += SPACE;
      continue;
    }
    if (cmd === '-' || cmd === '/' || cmd === '!' || cmd === '@') continue;
    if (cmd in accents && (!word || s[i] === '{' || spaced)) {
      const [g, e] = arg(s, i);
      const base = { '\\i': 'i', '\\j': 'j' }[g] ?? plainFromLatex(g);
      buf += ((base[0] ?? '') + accents[cmd]).normalize('NFC') + base.slice(1);
      i = e;
      continue;
    }
    if (cmd === 'textgk') {
      const [g, e] = arg(s, i);
      buf += fromGreekKeys(g);
      i = e;
      continue;
    }
    if (cmd === 'index') {
      const [g, e] = arg(s, i);
      push(
        N.index_mark.create({
          term: g
            .replace(/\|.*$/, '')
            .split('!')
            .map((x) =>
              plainFromLatex(
                x
                  .replace(/"@/g, '\uE002')
                  .replace(/^[^@]*@/, '')
                  .replaceAll('\uE002', '@'),
              ),
            )
            .join('!'),
        }),
      );
      i = e;
      continue;
    }
    if (cmd === 'typed') {
      const [, e0] = opt(s, i);
      const [g, e] = arg(s, e0);
      buf += g;
      i = e;
      continue;
    }
    if (cmd === 'lostref') {
      const [g, e] = arg(s, i);
      push(N.crossref.create({ target: g }));
      i = e;
      continue;
    }
    if (cmd === 'lostcite') {
      const [g, e] = arg(s, i);
      push(N.citation.create({ ids: g.split(',') }));
      i = e;
      continue;
    }
    if (cmd === 'fsize') {
      const [pt, e1] = arg(s, i);
      const [g, e] = arg(s, e1);
      sub(g, M.size.create({ pt: Number(pt) || 10 }).addToSet(cur));
      i = e;
      continue;
    }
    if (/^tc(ins|del)[xc]?$/.test(cmd)) {
      const [au, e1] = arg(s, i);
      const [date, e2] = arg(s, e1);
      const [g, e] = arg(s, e2);
      sub(g, M[cmd.slice(2, 5)].create({ author: plainFromLatex(au), date }).addToSet(cur));
      i = e;
      continue;
    }
    if (cmd === 'thanks') {
      const [g, e] = arg(s, i);
      push(N.footnote.create({ text: subText(g) }));
      i = e;
      continue;
    }
    if (cmd in commandChars) {
      buf += commandChars[cmd];
      if (s.startsWith('{}', i)) i += 2;
      continue;
    }
    if (cmd in STYLE) {
      const [g, e] = arg(s, i);
      sub(g, STYLE[cmd]().addToSet(cur));
      i = e;
      continue;
    }
    if (cmd in SWITCH) {
      flush();
      cur = SWITCH[cmd]().addToSet(cur);
      continue;
    }
    if (cmd === 'usym') {
      const [g, e] = arg(s, i);
      const p = parseInt(g, 16);
      buf += p > 31 && p < 0x110000 ? String.fromCodePoint(p) : '';
      i = e;
      continue;
    }
    if (cmd === 'textcolor') {
      const [mode, e0] = opt(s, i);
      const [col, e1] = arg(s, e0);
      const [g, e] = arg(s, e1);
      const k = colorMark(mode, col);
      sub(g, k ? k.addToSet(cur) : cur);
      i = e;
      continue;
    }
    if (cmd === 'color') {
      const [mode, e0] = opt(s, i);
      const [col, e] = arg(s, e0);
      flush();
      const k = colorMark(mode, col);
      if (k) cur = k.addToSet(cur);
      i = e;
      continue;
    }
    if (cmd === 'shortstart') {
      if (s.startsWith('{}', i)) i += 2;
      continue;
    }
    if (cmd === 'IEEEPARstart') {
      const [a, e1] = arg(s, i);
      const [b, e] = arg(s, e1);
      const f = /^\\fsize\{[\d.]+\}\{/.exec(b || s.slice(e));
      if (f) {
        sub(`${f[0]}${a}}`, cur);
        sub(b, cur);
      } else sub(a + b, cur);
      i = e;
      continue;
    }
    if (cmd === 'tcbr') {
      const [k, e1] = arg(s, i);
      const [au, e2] = arg(s, e1);
      const [date, e] = arg(s, e2);
      i = e;
      brk = (k === 'del' ? M.del : M.ins).create(changeOf(k, au, date));
      continue;
    }
    if (cmd === 'ensuremath') {
      const [g, e] = arg(s, i);
      const w = /^\\([a-zA-Z]+)$/.exec(g.trim())?.[1];
      i = e;
      if (g === '-') buf += '−';
      else if (w && w in mathChars) buf += mathChars[w];
      else push(N.inline_math.create({ latex: g }));
      continue;
    }
    // A bare math command in text: an error in LaTeX, but its meaning is plain.
    if (word && cmd in mathChars) {
      buf += mathChars[cmd];
      if (s.startsWith('{}', i)) i += 2;
      else if (spaced && /[A-Za-z0-9]/.test(s[i] ?? '')) buf += ' ';
      continue;
    }
    if (/^cite[a-z]*$/.test(cmd)) {
      let e = i;
      for (;;) {
        const [o, x] = opt(s, e);
        if (o === null) break;
        e = x;
      }
      const [g, x] = arg(s, e);
      push(
        N.citation.create({
          ids: g
            .split(',')
            .filter((k) => k.trim())
            .map(bookKey),
        }),
      );
      i = x;
      continue;
    }
    if (cmd === 'ref' || cmd === 'eqref' || cmd === 'autoref' || cmd === 'cref' || cmd === 'Cref') {
      const [g, e0] = arg(s, i);
      let bare = false,
        e = e0;
      const sf = cmd === 'ref' ? /^\(([a-z])\)/.exec(s.slice(e0, e0 + 3)) : null;
      if (cmd === 'ref') {
        // "Fig.~\ref{x}" becomes one cross-reference; a lone \ref keeps just the number.
        const pre = /(?:(?:Fig\.|Figure|Table|TABLE|Section|Sec\.|Appendix|Algorithm|Chapter|Part)[ \u00a0]|\()$/.exec(
          buf,
        );
        if (pre && (pre[0] !== '(' || s[e] === ')')) {
          buf = buf.slice(0, -pre[0].length);
          if (pre[0] === '(') {
            push(N.crossref.create({ target: g, bare: false }));
            i = e + 1;
            continue;
          }
        } else bare = true;
        if (sf) e += 3;
      }
      push(N.crossref.create({ target: g, bare, sub: sf?.[1] ?? '' }));
      i = e;
      continue;
    }
    if (cmd === 'footnote') {
      const [g, e] = arg(s, i);
      push(N.footnote.create({ text: subText(g, true) }));
      i = e;
      continue;
    }
    if (cmd === 'url' || cmd === 'nolinkurl' || cmd === 'path') {
      const [g, e] = arg(s, i);
      buf += g.replace(/\\([_%#&~])/g, '$1');
      i = e;
      continue;
    }
    if (cmd === 'href') {
      const [, e1] = arg(s, i);
      const [g, e] = arg(s, e1);
      sub(g, cur);
      i = e;
      continue;
    }
    if (TRANSPARENT.has(cmd)) {
      if (s[i] === '{') {
        const [g, e] = arg(s, i);
        sub(g, cur);
        i = e;
      }
      continue;
    }
    if (IGNORED.has(cmd)) continue;
    if (IGNORED_ARG.has(cmd.replace('*', ''))) {
      i = arg(s, i)[1];
      continue;
    }
    // Anything else is kept verbatim: it still compiles, and nothing is lost.
    let e = i;
    for (;;) {
      if (s[e] === '[') e = group(s, e, '[', ']')[1];
      else if (s[e] === '{') e = group(s, e)[1];
      else break;
    }
    push(N.raw_inline.create({ latex: s.slice(at, e).trim() }));
    if (e === i && spaced) buf += ' ';
    i = e;
  }
  flush();
  return out;
}
/** Index of the `$` that closes math starting at i; text inside \mbox may hold its own. */
function endMath(s: string, i: number): number {
  let d = 0;
  for (; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '{') d++;
    else if (s[i] === '}') d--;
    else if (s[i] === '$' && d <= 0) return i;
  }
  return s.length;
}
export const plainFromLatex = (s: string) =>
  inlineFromLatex(s)
    .map((n) => (n.isText ? n.text : n.type.name === 'inline_math' ? n.attrs.latex : ''))
    .join('')
    .replaceAll(SPACE, ' ')
    .trim();
/** A control space, until ordinary runs of spaces have been collapsed. */
const SPACE = '\ue5a0';

function trimmed(nodes: PMNode[]): Fragment {
  const a = [...nodes];
  const fix = (idx: number, re: RegExp) => {
    while (a.length) {
      const n = a.at(idx)!;
      if (!n.isText) {
        if (n.type.name === 'hard_break') {
          a.splice(idx < 0 ? a.length - 1 : 0, 1);
          continue;
        }
        break;
      }
      if (n.marks.some((m) => m.type === M.ins || m.type === M.del)) break; // a tracked space can matter once the words beside it are rejected
      const t = n.text!.replace(re, '');
      if (t === n.text) break;
      if (t) {
        a.splice(idx < 0 ? a.length - 1 : 0, 1, schema.text(t, n.marks));
        break;
      }
      a.splice(idx < 0 ? a.length - 1 : 0, 1);
    }
  };
  fix(0, /^[ \n]+/);
  fix(-1, /[ \n]+$/);
  // Collapse double spaces left where commands were dropped.
  return Fragment.fromArray(
    a.map((n) => (n.isText ? schema.text(n.text!.replace(/ {2,}/g, ' ').replaceAll(SPACE, ' '), n.marks) : n)),
  );
}
const inl = (s: string) => {
  const f = trimmed(inlineFromLatex(s));
  let out = Fragment.empty;
  f.forEach((n) => {
    out = out.append(Fragment.from(n));
  });
  return out;
};

const unalign = (s: string) =>
  /^\\begin\{(aligned|split)\}(?:\[\w\])?([\s\S]*)\\end\{\1\}$/.exec(s.trim())?.[2].trim() ?? s.trim();
function equationNode(body: string, env: string, labels: Map<string, string>): PMNode {
  const ids: string[] = [];
  let latex = body
    .replace(/\\label\s*\{([^}]*)\}/g, (_, l) => {
      ids.push(l);
      return '';
    })
    .replace(/\\(nonumber|notag|IEEEnonumber)\b/g, '')
    .trim();
  latex = latex === '\\,' ? '' : unalign(latex);
  if (/^(IEEE)?eqnarray/i.test(env))
    latex = latex.replace(/^\{[rclRCLs?*']+\}/, '').replace(/&\s*(\\?[=<>]|\\[a-z]+)\s*&/g, '&$1 ');
  latex = mathSrc(latex);
  const id = ids[0] ?? newId('eq');
  for (const l of ids) labels.set(l, id);
  return N.equation.create({ latex: latex.trim(), id, numbered: !env.endsWith('*') && env !== '[' });
}

/** Every line of an align has its own number, unless it says otherwise. Lines without one stay with the next line that has it. */
function numberedLines(body: string): string[] {
  const cols = /^\s*\{[rclRCLs?*'\s]+\}/.exec(body)?.[0] ?? '',
    out: string[] = [];
  let cur: string[] = [];
  for (const raw of splitTop(body.slice(cols.length), '\\\\')) {
    const l = raw.replace(/^\s*\[[^\]]*\](?=\s)/, '');
    if (!l.trim()) continue;
    cur.push(l);
    if (!/\\(nonumber|notag|IEEEnonumber|IEEEyesnumber)\b/.test(l)) {
      out.push(cols + cur.join('\\\\'));
      cur = [];
    }
  }
  if (cur.length) {
    if (out.length) out.push(`${out.pop()}\\\\${cur.join('\\\\')}`);
    else out.push(cols + cur.join('\\\\'));
  }
  return out.length ? out : [body];
}

function splitTop(s: string, sep: '&' | '\\\\'): string[] {
  const out: string[] = [];
  let cur = '',
    d = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{') d++;
    else if (s[i] === '}') d--;
    if (s[i] === '$') {
      const e = endMath(s, i + 1);
      cur += s.slice(i, e + 1);
      i = e;
      continue;
    }
    if (s[i] === '\\' && s.startsWith('\\begin{', i)) {
      const env = arg(s, i + 6)[0],
        e = matchEnd(s, i + 8 + env.length, env);
      if (e > 0) {
        const to = e + 6 + env.length;
        cur += s.slice(i, to);
        i = to - 1;
        continue;
      }
    }
    if (!d && s.startsWith(sep, i)) {
      out.push(cur);
      cur = '';
      i += sep.length - 1;
      if (sep !== '&') {
        if (s[i + 1] === '*') i++;
        const k = skip(s, i + 1);
        if (s[k] === '[') i = group(s, k, '[', ']')[1] - 1;
      }
      continue;
    }
    if (s[i] === '\\') {
      cur += s[i] + (s[i + 1] ?? '');
      i++;
      continue;
    }
    cur += s[i];
  }
  return [...out, cur];
}
const alignOf = (spec: string) =>
  /raggedright|^l|\|l/.test(spec)
    ? 'left'
    : /raggedleft|^r|\|r/.test(spec)
      ? 'right'
      : /^[pmbX]|\|[pmbX]/.test(spec) && !/centering/.test(spec)
        ? 'left'
        : 'center';
function columns(spec: string): string[] {
  const out: string[] = [];
  let pre = '',
    i = 0;
  while (i < spec.length) {
    const c = spec[i];
    if (c === '*') {
      const [n, e1] = arg(spec, i + 1);
      const [g, e] = arg(spec, e1);
      for (let k = 0; k < Number(n); k++) out.push(...columns(g));
      i = e;
      continue;
    }
    if ('>@!<'.includes(c)) {
      const [g, e] = arg(spec, i + 1);
      if (c === '>') pre += g;
      i = e;
      continue;
    }
    if ('lcrSX'.includes(c)) {
      out.push(alignOf(pre || c));
      pre = '';
      i++;
      continue;
    }
    if ('pmb'.includes(c)) {
      out.push(alignOf(pre || c));
      pre = '';
      i = arg(spec, i + 1)[1];
      continue;
    }
    i++;
  }
  return out;
}
function tableNode(body: string, wide: boolean, labels: Map<string, string>): PMNode | null {
  const m = /\\begin\{(tabular[x*]?|array)\}/.exec(body);
  if (!m) return null;
  let i = m.index + m[0].length;
  if (m[1] === 'tabularx' || m[1] === 'tabular*') i = arg(body, i)[1];
  i = opt(body, i)[1];
  const [spec, start] = arg(body, i);
  const end = body.lastIndexOf(`\\end{${m[1]}}`);
  if (end < 0) return null;
  const inner = body.slice(start, end),
    aligns = columns(spec);
  const cap = caption(body, labels, 'tab');
  const tl = /\\tablelook\{(\w*)\}\{(\d+)\}\{(\d+)\}\{([^}]*)\}/.exec(body);
  const lines = (inner.match(/\\hline/g) ?? []).length;
  const look =
    tl?.[1] ??
    (/\\rowcolor/.test(inner)
      ? 'shaded'
      : spec.includes('|')
        ? 'grid'
        : /\\hline\s*\\hline/.test(inner)
          ? 'double'
          : lines > 4
            ? 'rows'
            : !lines && !/rule/.test(inner)
              ? 'plain'
              : 'three');
  const dec = (/dec=([\d.]+)/.exec(tl?.[4] ?? '')?.[1] ?? '').split('.').map(Number);
  const size = Number(/size=([\d.]+)/.exec(tl?.[4] ?? '')?.[1]) || 8;
  const rows: { tc: Change | null; cells: { tex: string; cs: number; rs: number; align?: string }[] }[] = [];
  const headAt: number[] = [];
  let open = 0;
  const parts = splitTop(inner, '\\\\');
  for (const [at, raw] of parts.entries()) {
    let r = raw;
    const rules =
      /^\s*(?:\\(toprule|midrule|bottomrule|hline|cline|cmidrule|addlinespace|specialrule|rule)\b(?:\([^)]*\))?(?:\[[^\]]*\])?(?:\{[^}]*\})*\s*)+/.exec(
        r,
      );
    if (rules) {
      if (rows.length && /midrule|hline/.test(rules[0])) headAt.push(rows.length);
      r = r.slice(rules[0].length);
    }
    let tc: Change | null = null;
    if (/^\s*\\tcrow\{/.test(r)) {
      const [k, e1] = arg(r, r.indexOf('{'));
      const [au, e2] = arg(r, e1);
      const [date, e] = arg(r, e2);
      tc = changeOf(k, au, date);
      r = r.slice(e);
    }
    r = r.replace(/^\s*\\(rowcolor|cellcolor)(\[\w+\])?\{[^}]*\}(\[[^\]]*\])*/, '').replace(/^\s*\{\}(?=[[*])/, '');
    // An empty line is a row in a table of one column, or under a cell merged downwards; elsewhere it is only space.
    if (!r.trim() && !tc && (at === parts.length - 1 || (aligns.length > 1 && open <= rows.length))) continue;
    rows.push({
      tc,
      cells: splitTop(r, '&').map((c) => {
        let t = c.trim(),
          cs = 1,
          rs = 1,
          align: string | undefined;
        let q = /^\\multicolumn/.exec(t);
        if (q) {
          const [n, e1] = arg(t, q[0].length);
          const [sp, e2] = arg(t, e1);
          const [g] = arg(t, e2);
          cs = Number(n) || 1;
          align = columns(sp)[0];
          t = g.trim();
        }
        q = /^\\multirow(\[\w\])?/.exec(t);
        if (q) {
          const [n, e1] = arg(t, q[0].length);
          const [, e2] = arg(t, opt(t, e1)[1]);
          const [g] = arg(t, opt(t, e2)[1]);
          rs = Math.abs(Number(n)) || 1;
          open = Math.max(open, rows.length + rs);
          t = g.trim();
        }
        q = /^\\shortstack(\[\w\])?/.exec(t);
        if (q) t = arg(t, q[0].length)[0];
        t = t
          .replace(LEADPAD, '$1')
          .replace(TAILPAD, '$1')
          .replace(/^\{\}(?=[[*])/, '');
        return { tex: t, cs, rs, align };
      }),
    });
  }
  if (!rows.length) return null;
  const cols = Math.max(aligns.length, ...rows.map((r) => r.cells.reduce((a, c) => a + c.cs, 0)));
  const headers = tl ? Number(/head=(\d+)/.exec(tl[4])?.[1] ?? tl[2]) : (headAt[0] ?? 0),
    headCols = tl ? Number(tl[3]) : 0;
  const covered = new Set<string>();
  const pmRows: PMNode[] = [];
  rows.forEach((row, r) => {
    const cells: PMNode[] = [];
    let c = 0;
    const cell = (tex: string, cs: number, rs: number, al: string) => {
      const head = r < headers || c < headCols,
        align = !head && cs === 1 && dec.includes(c + 1) ? 'decimal' : al;
      let t = tex.replace(/^\\(centering|raggedright|raggedleft)\s+(?=\\textbf)/, '');
      if (head) {
        const b = /^\\textbf\s*\{/.exec(t);
        if (b) {
          const [g, e] = group(t, b[0].length - 1);
          if (e === t.length) t = g;
          if (/^\\shortstack\{/.test(t)) t = arg(t, 11)[0];
        }
      } else t = boldLines(t);
      const ps = splitTop(
        t.replace(/ ?\\newline\b/g, '\\\\').replace(/^\\(centering|raggedright|raggedleft)\s+/, ''),
        '\\\\',
      ).map((p0) => {
        const [p, tc] = takeChange(p0);
        return N.paragraph.create({ tc }, inl(p.trim() === '~' ? '' : p.replace(/^\s*\{\}/, '')));
      });
      cells.push(N[head ? 'table_header' : 'table_cell'].create({ colspan: cs, rowspan: rs, align }, ps));
    };
    for (const x of row.cells) {
      if (c >= cols) break;
      if (covered.has(`${r},${c}`)) {
        c += x.cs;
        continue;
      }
      const cs = Math.min(x.cs, cols - c),
        rs = Math.min(x.rs, rows.length - r);
      for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) covered.add(`${r + a},${c + b}`);
      cell(x.tex, cs, rs, x.align ?? aligns[c] ?? 'center');
      c += cs;
    }
    for (; c < cols; c++) if (!covered.has(`${r},${c}`)) cell('', 1, 1, aligns[c] ?? 'center');
    pmRows.push(N.table_row.create({ tc: row.tc }, cells));
  });
  return N.table_block.create({ id: cap.id, wide, look, size, fit: /fit/.test(tl?.[4] ?? '') ? 'column' : 'content' }, [
    N.caption.create(null, cap.content),
    N.table.create(null, pmRows),
  ]);
}
/** Bold around several lines becomes bold in each line. */
function boldLines(t: string): string {
  const b = /^\\textbf\s*\{/.exec(t);
  if (!b) return t;
  let [g, e] = group(t, b[0].length - 1);
  if (e !== t.length) return t;
  if (/^\\shortstack\{/.test(g)) g = arg(g, 11)[0];
  const l = splitTop(g.replace(/ ?\\newline\b/g, '\\\\'), '\\\\');
  return l.length < 2 ? t : l.map((x) => (x.trim() && x.trim() !== '~' ? `\\textbf{${x.trim()}}` : '~')).join('\\\\');
}
/** `date;author;date` holds the insertion under a deletion. */
const changeOf = (kind: string, au: string, date: string): Change => {
  const [d, a0, d0] = date.split(';');
  return {
    kind: kind as 'ins' | 'del',
    author: plainFromLatex(au),
    date: d,
    ...(d0 !== undefined ? { was: { kind: 'ins', author: plainFromLatex(a0), date: d0 } } : {}),
  };
};
const takeChange = (t: string): [string, Change | null] => {
  const m = /\\tcpar\{(ins|del)\}/.exec(t);
  if (!m) return [t, null];
  const [au, e1] = arg(t, m.index + m[0].length);
  const [date, e] = arg(t, e1);
  return [t.slice(0, m.index) + t.slice(e), changeOf(m[1], au, date)];
};
function caption(body: string, labels: Map<string, string>, prefix: string) {
  const i = body.search(/\\caption\s*[[{]/);
  let content = Fragment.empty,
    rest = body;
  if (i >= 0) {
    const [, e] = opt(body, i + 8);
    const [g, e2] = arg(body, e);
    content = inl(g.replace(/\\label\s*\{[^}]*\}/g, ''));
    rest = body.slice(0, i) + (g.match(/\\label\s*\{[^}]*\}/)?.[0] ?? '') + body.slice(e2);
  }
  const id =
    /\\label\s*\{([^}]*)\}\s*(?![\s\S]*\\label)/.exec(rest.replace(/\\label\{ix:\d+\}/g, ''))?.[1] ?? newId(prefix);
  for (const m of body.matchAll(/\\label\s*\{([^}]*)\}/g)) if (!/^ix:\d+$/.test(m[1])) labels.set(m[1], id);
  for (const m of body.matchAll(/(\\index\{(?:[^{}]|\{[^{}]*\})*\})\\label\{ix:\d+\}/g))
    content = content.append(Fragment.fromArray(inlineFromLatex(m[1])));
  return { id, content };
}
/** Notes are plain text: what they point at is held as \uE000…\uE001 until everything has its number. */
const subText = (t: string, refs = false) =>
  inlineFromLatex(t.replace(/\\label\s*\{[^}]*\}/g, ''))
    .map((n) =>
      n.isText
        ? n.text
        : n.type.name === 'inline_math'
          ? `$${n.attrs.latex}$`
          : refs && n.type.name === 'crossref'
            ? `\uE000${n.attrs.bare ? 'b' : 'r'}${n.attrs.sub ? `(${n.attrs.sub})` : ''}|${n.attrs.target}\uE001`
            : refs && n.type.name === 'citation'
              ? `\uE000c|${n.attrs.ids.join()}\uE001`
              : '',
    )
    .join('')
    .replaceAll(SPACE, ' ')
    .trim();
/** What stands in a figure: its pictures in rows, and what is left for the caption of the whole. */
interface Parts {
  images: (FigImage & { names: string[] })[];
  rest: string;
  grid: { cell: number; frame: boolean } | null;
  /** Parts that hold no picture: an empty cell takes their place, and this is what stood there. */
  odd: [number, string][];
  /** Parts of the page beside each other, each with a caption: figures of their own. */
  boxes: { body: string; width: number }[];
}
const namesIn = (s: string) =>
  [...s.matchAll(/\\label\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((x) => !/^ix:\d+$/.test(x));
function figureParts(body: string, full: number, one: boolean, wide: boolean, asset: (p: string) => string): Parts {
  const out: Parts = { images: [], rest: '', grid: null, odd: [], boxes: [] };
  /** A length as a part of the figure's width; `own` is the width of the box around it. */
  const size = (s: string, own: number | null): number | null => {
    const w = /^\s*([\d.]*)\s*(\\\w+|in|cm|mm|pt)/.exec(s);
    if (!w) return null;
    const v = w[1] === '' ? 1 : Number(w[1]),
      unit = { in: 72.27, cm: 28.45, mm: 2.845, pt: 1 }[w[2]];
    if (unit) return (v * unit) / full;
    if (own !== null) return v * own;
    return one
      ? v
      : w[2] === '\\textwidth' && !wide
        ? Math.min(1, v * 2.05)
        : w[2] === '\\columnwidth' && wide
          ? v * 0.488
          : v;
  };
  let row = false;
  /** Goes through a piece and gives back what belongs to no picture. */
  const walk = (s: string, own: number | null): string => {
    const re =
      /\\includegraphics\*?|\\begin\{(subfigure|subcaptionblock|minipage)\*?\}|\\(subfloat|subfigure|subcaptionbox)(?![a-zA-Z])\*?|\\(?:caption|captionof|subcaption)(?![a-zA-Z])\*?|\\figgrid(?![a-zA-Z])|\\\\|\\(?:par|newline)(?![a-zA-Z])|\n[ \t]*\n/g;
    let rest = '',
      at = 0,
      m: RegExpExecArray | null;
    const go = (e: number) => {
      at = e;
      re.lastIndex = e;
    };
    /** Lines that end inside a box begin no new row outside it. */
    const boxed = (inner: string, width: number | null) => {
      const k = out.images.length,
        before = row;
      row = false;
      const left = walk(inner, width),
        { br: _br, ...first } = out.images[k] ?? {};
      if (out.images[k])
        out.images[k] = { ...first, ...(before && k ? { br: true as const } : {}) } as Parts['images'][0];
      row = before && !out.images[k];
      return left;
    };
    /** One sub-picture, with its caption and its names. */
    const piece = (inner: string, cap: string, width: number | null) => {
      const k = out.images.length,
        names = namesIn(cap + inner);
      const left = boxed(inner, width);
      // A part without a picture keeps its letter, its caption and its names.
      if (!out.images[k]) {
        out.odd.push([k, left.replace(/\\(centering|label\s*\{[^}]*\})/g, '').trim()]);
        out.images.push({
          asset: '',
          width: Math.max(0.05, Math.min(1, Math.round((width ?? 0.48) * 1000) / 1000)),
          sub: '',
          names: [],
          ...(row && k ? { br: true as const } : {}),
        });
        row = false;
      }
      const im = out.images[k];
      im.sub = subText(cap, true);
      im.names = names;
      return '';
    };
    while ((m = re.exec(s))) {
      const t = m[0];
      if (/^\\(sub)?caption(of)?\*?$/.test(t)) {
        // The words of a caption hold no rows and no pictures.
        rest += s.slice(at, m.index);
        let e = re.lastIndex;
        if (t.startsWith('\\captionof')) e = arg(s, e)[1];
        go(arg(s, opt(s, e)[1])[1]);
        rest += s.slice(m.index, at);
        continue;
      }
      rest += s.slice(at, m.index);
      if (t.startsWith('\\includegraphics')) {
        const [o, e1] = opt(s, re.lastIndex),
          [path, e2] = arg(s, e1),
          w = /width\s*=\s*([^,]*)/.exec(o ?? ''),
          from = /^\\invertedfrom\{([^}]*)\}/.exec(s.slice(e2));
        const width = (w && size(w[1], own)) ?? own ?? 1;
        out.images.push({
          asset: /^figures\/(\.\w+)?$/.test(path.trim()) ? '' : asset(path.trim()),
          width: Math.max(0.05, Math.min(1, Math.round(width * 1000) / 1000)),
          sub: '',
          names: [],
          ...(from ? { from: asset(from[1]) } : {}),
          ...(row && out.images.length ? { br: true as const } : {}),
        });
        row = false;
        go(e2 + (from?.[0].length ?? 0));
      } else if (m[1]) {
        const env = t.slice(7, -1),
          start = re.lastIndex;
        let e = start;
        for (let x = opt(s, e); x[0] !== null; x = opt(s, e)) e = x[1];
        const [w, e2] = arg(s, e);
        // Boxes of the same kind may stand in each other.
        let d = 1,
          end = s.length,
          next = s.length;
        for (const x of s.slice(e2).matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
          if (x[2] !== env) continue;
          d += x[1] === 'begin' ? 1 : -1;
          if (d) continue;
          end = e2 + x.index;
          next = end + x[0].length;
          break;
        }
        const inner = s.slice(e2, end),
          width = Math.min(1, size(w, own) ?? own ?? 1),
          c = /\\(?:sub)?caption(?:of\s*\{[^}]*\})?\*?\s*(?=[[{])/.exec(inner);
        go(next);
        if (m[1] === 'minipage' && (!c || !/^\\subcaption/.test(c[0]))) {
          if (c && /\\includegraphics/.test(inner)) out.boxes.push({ body: inner, width });
          rest += boxed(inner, width);
          continue;
        }
        if (!c) {
          rest += piece(inner, '', width);
          continue;
        }
        const e3 = opt(inner, c.index + c[0].length)[1],
          [cap, e4] = arg(inner, e3);
        rest += piece(inner.slice(0, c.index) + inner.slice(e4), cap, width);
      } else if (m[2]) {
        let e = re.lastIndex,
          cap = '',
          w: string | null = null;
        if (m[2] === 'subcaptionbox') {
          [cap, e] = arg(s, e);
          [w, e] = opt(s, e);
          e = opt(s, e)[1];
        } else
          for (let x = opt(s, e); x[0] !== null; x = opt(s, e)) {
            cap = x[0].replace(/^\{([\s\S]*)\}$/, (all, g) => (group(x[0]!, 0)[1] === x[0]!.length ? g : all));
            e = x[1];
          }
        const [inner, e2] = arg(s, e);
        go(e2);
        rest += piece(inner, cap, (w !== null ? size(w, own) : null) ?? own);
      } else if (t === '\\figgrid') {
        const [line, e1] = opt(s, re.lastIndex),
          [h, e2] = arg(s, e1);
        out.grid = { cell: size(h, null) ?? 0, frame: line !== null };
        go(e2);
      } else {
        row = true;
        go(re.lastIndex);
        rest += t;
      }
    }
    return rest + s.slice(at);
  };
  out.rest = walk(body, null);
  return out;
}
function figureNode(
  body: string,
  wide: boolean,
  labels: Map<string, string>,
  subs: Map<string, string>,
  asset: (p: string) => string,
  book = false,
  left: (what: string) => void = () => {},
  /** The text runs in one column, so \textwidth is no wider than the figure. */
  single = book,
  scale = 1,
): PMNode | PMNode[] | null {
  if (
    /\\begin\{(tikzpicture|algorithm|tabular)/.test(body) ||
    (!/\\includegraphics/.test(body) &&
      body
        .replace('\\fbox{\\rule{0pt}{1in}\\hspace{2in}}', '')
        .replace(/\\(caption|label)\b\s*(\[[^\]]*\])?\{([^{}]|\{([^{}]|\{[^{}]*\})*\})*\}|\\\w+|\[\w+\]/g, '')
        .trim())
  )
    return null;
  const {
    images: got,
    rest,
    grid,
    odd,
    boxes,
  } = figureParts(body, book ? BOOK.w : wide ? 516 : 252, single, wide, asset);
  if (boxes.length > 1 && boxes.length === [...rest.matchAll(/\\caption(?![a-zA-Z])/g)].length)
    return boxes.flatMap(
      (b) => figureNode(b.body, wide, labels, subs, asset, book, left, single, scale * b.width) ?? [],
    );
  const cap = caption(rest, labels, 'fig');
  for (const [i, what] of odd)
    if (what)
      left(
        `Figure “${cap.content.textBetween(0, cap.content.size).slice(0, 60)}”, part (${letter(i)}): ${what.replace(/\s+/g, ' ').slice(0, 200)}`,
      );
  const images = tidyRows(
    got.map(({ names: _names, ...im }) => ({
      ...im,
      width: Math.max(0.05, Math.round(im.width * scale * 1000) / 1000),
    })),
  );
  got.forEach(({ names }, i) => {
    for (const l of names) {
      labels.set(l, cap.id);
      if (got.length > 1 && i < 26) subs.set(l, letter(i));
    }
  });
  // Empty cells need a grid. A file that went through an older version has lost it.
  const cells =
    grid ??
    (images.some((x) => !x.asset)
      ? { cell: Math.round(Math.max(...images.map((x) => x.width)) * 720) / 1000, frame: false }
      : null);
  return N.figure.create(
    { id: cap.id, wide, images, ...(cells && images.length > 1 ? cells : {}) },
    N.caption.create(null, cap.content),
  );
}

const NOMEN = /nomenclature|symbols|notation/i;
/** The nomenclature. Null when an item holds more than text, such as an equation of its own: then it stays code. */
function nomenNode(inner: string): PMNode | null {
  const s = inner.slice(opt(inner, 0)[0] !== null ? opt(inner, 0)[1] : 0),
    rows: PMNode[] = [];
  let tc: Change | null = null,
    sym: string | null = null,
    start = 0,
    bad = false,
    i = 0;
  const paras = (t: string) =>
    t.split(/\n[ \t]*\n+|\\par\b|\\newline\b/).map((x) => {
      const [u, c] = takeChange(x);
      return N.paragraph.create({ tc: c }, inl(u.trim() === '~' ? '' : u));
    });
  const close = (to: number) => {
    const t = s.slice(start, to).trim();
    if (/\\begin\s*\{|\\\[|\$\$/.test(t) || (sym === null && t)) bad = true;
    if (sym !== null && !bad) {
      rows.push(symbolRow([N.paragraph.create(null, inl(sym))], paras(t), tc));
      tc = null;
    }
    sym = null;
  };
  while (i < s.length) {
    if (s[i] === '$') {
      i = endMath(s, i + 1) + 1;
      continue;
    }
    if (s[i] === '{') {
      i = group(s, i)[1];
      continue;
    }
    if (s[i] !== '\\') {
      i++;
      continue;
    }
    const m = /^\\([a-zA-Z]+)/.exec(s.slice(i, i + 40));
    if (!m) {
      i += 2;
      continue;
    }
    const e = i + m[0].length;
    if (m[1] === 'item') {
      close(i);
      const [l, x] = opt(s, e);
      sym = l ?? '';
      i = start = x;
    } else if (m[1] === 'nomgroup') {
      close(i);
      const [g, x] = arg(s, e);
      rows.push(groupRow([N.paragraph.create(null, inl(g))], tc));
      tc = null;
      i = start = x;
    } else if (m[1] === 'tcitem') {
      close(i);
      const [k, e1] = arg(s, e);
      const [au, e2] = arg(s, e1);
      const [date, x] = arg(s, e2);
      tc = changeOf(k, au, date);
      i = start = x;
    } else i = e;
  }
  close(s.length);
  return bad || !rows.length ? null : makeNomen(rows);
}

export interface ParseOptions {
  asset?: (path: string) => string;
  bib?: (keys: string[]) => PMNode[];
  /** Told what of a figure could not be taken over. */
  left?: (what: string) => void;
}

/** Footnotes our export typeset after a float go back to their marks. Numbers start again in each chapter of a book, so a mark takes the text of its own chapter: the next one with its number, or else the one before. */
function notesToMarks(body: string): string {
  interface Note {
    k: string;
    ch: number;
    from: number;
    to: number;
    text?: string;
  }
  const marks: Note[] = [],
    texts: Note[] = [];
  let ch = 0;
  const re =
    /\\(?:unnum)?chapter\b|\n?(?:\\setcounter\{footnote\}\{\d+\}\s*)?\\footnotetext\[(\d+)\]\s*(?=\{)|(?:\\protect\s*)?\\footnotemark\[(\d+)\]/g;
  for (let m; (m = re.exec(body));) {
    const from = m.index;
    if (m[1]) {
      const [text, to] = group(body, re.lastIndex);
      texts.push({ k: m[1], ch, from, to, text });
      re.lastIndex = to;
    } else if (m[2]) marks.push({ k: m[2], ch, from, to: re.lastIndex });
    else ch++;
  }
  const after = (n: Note, l: Note[]) => l.find((t) => t.from > n.from) ?? l.at(-1);
  for (const n of marks) {
    const l = texts.filter((t) => t.k === n.k);
    n.text = (
      after(
        n,
        l.filter((t) => t.ch === n.ch),
      ) ?? after(n, l)
    )?.text;
  }
  let out = '',
    at = 0;
  for (const n of [...marks, ...texts].sort((a, b) => a.from - b.from)) {
    out += body.slice(at, n.from);
    if (marks.includes(n)) out += n.text === undefined ? body.slice(n.from, n.to) : `\\footnote{${n.text}}`;
    at = n.to;
  }
  return out + body.slice(at);
}

/** Chapters of other people's books often use one key for different works. In the later chapter that key gets a name of its own. */
function ownLists(body: string): string {
  const seen = new Map<string, string>();
  const plain = (t: string) => t.replace(/\\newblock|[\s{}~]+/g, ' ').trim();
  return body
    .split(/(?=\\(?:unnum)?chapter\b)/)
    .map((part) => {
      const names = new Map<string, string>();
      for (const l of part.matchAll(/\\begin\{thebibliography\}([\s\S]*?)\\end\{thebibliography\}/g))
        for (const x of l[1].split(/\\bibitem\b/).slice(1)) {
          const [key, e] = arg(x, opt(x, 0)[1]),
            id = bookKey(key),
            t = plain(x.slice(e));
          if (seen.has(id) && seen.get(id) !== t) {
            let k = 2;
            while (seen.has(`${id}-${k}`) && seen.get(`${id}-${k}`) !== t) k++;
            names.set(id, `${id}-${k}`);
            seen.set(`${id}-${k}`, t);
          } else seen.set(id, t);
        }
      if (!names.size) return part;
      const to = (k: string) => names.get(bookKey(k)) ?? k.trim();
      return part
        .replace(
          /(\\cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*){0,2})\{([^{}]*)\}/g,
          (_, c, l) => `${c}{${l.split(',').map(to).join(',')}}`,
        )
        .replace(/(\\bibitem\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\]\s*)?)\{([^{}]*)\}/g, (_, c, k) => `${c}{${to(k)}}`);
    })
    .join('');
}

export function parseLatex(source: string, opts: ParseOptions = {}): PMNode {
  const src = source.replace(/\r\n?/g, '\n');
  const asset = opts.asset ?? ((p) => p.split('/').pop()!);
  const labels = new Map<string, string>(),
    /** The letters of the pictures that have a name of their own. */
    subs = new Map<string, string>();
  const cls =
      /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{(article|report|scrartcl|scrreprt|elsarticle|memoir|amsart)\}/.exec(
        source,
      ),
    oneColumn = !!cls && !/twocolumn|5p/.test(cls[1] ?? '') && !/\\twocolumn\b/.test(source);
  const begin = src.indexOf('\\begin{document}');
  const pre = begin < 0 ? '' : src.slice(0, begin);
  const endDoc = src.lastIndexOf('\\end{document}');
  const setup = readSetup(pre),
    book = setup.look === 'book';
  let body = stripComments(src.slice(begin < 0 ? 0 : begin + 16, endDoc < 0 ? undefined : endDoc)).replace(
    /^\s*\\(IEEEoverridecommandlockouts)\b/gm,
    '',
  );
  body = notesToMarks(body);
  if (book) body = ownLists(body);
  // Our own files mark the custom part; for others keep macros and extra packages.
  const own = /% --- custom preamble ---\n([\s\S]*?)\n% --- end custom preamble ---/.exec(pre)?.[1];
  const isOwn = pre.includes('\\pdftrailerid{}');
  const preamble = own ?? (isOwn ? '' : foreignPreamble(stripComments(pre)));
  const full = stripComments(pre) + '\n' + body;
  const cmd = (name: string): string | null => {
    const m = new RegExp(`\\\\${name}\\s*(?:\\[[^\\]]*\\])?\\s*\\{`).exec(full);
    return m ? group(full, m.index + m[0].length - 1)[0] : null;
  };

  let title = cmd('title') ?? '';
  let author = (cmd('author') ?? '').replace(/^\s*\\paperauthor\s*/, '');
  const thanks: string[] = [];
  // The first ones of a book can be footnotes beside a name, which stay where they are.
  const beside = book ? Number([...pre.matchAll(/\\def\\markednotes\{(\d+)\}/g)].at(-1)?.[1] ?? 0) : 0;
  let from = 0;
  for (let k = title.split(/\\thanks\s*\{/).length - 1; k < beside; k++) {
    const m = /\\thanks\s*\{/.exec(author.slice(from));
    if (!m) break;
    from = group(author, from + m.index + m[0].length - 1)[1];
  }
  for (const re = /\\thanks\s*\{/g; ;) {
    re.lastIndex = from;
    const m = re.exec(author);
    if (!m) break;
    const [g, e] = group(author, m.index + m[0].length - 1);
    thanks.push(...g.split(/\\endgraf\n?/));
    author = author.slice(0, m.index) + author.slice(e);
  }
  author = author.replace(/\\IEEEauthorblockN\s*\{/g, '{').replace(/\\IEEEauthorblockA\s*\{/g, '{');
  const mb = book ? null : /\\markboth\s*\{/.exec(full);
  let journal = '',
    issue = '',
    running = '';
  if (mb) {
    const [a, e] = group(full, mb.index + mb[0].length - 1);
    ({ journal, issue } = splitJournal(plainFromLatex(a)));
    running = plainFromLatex(arg(full, e)[0]);
    if (running === plainFromLatex(a)) running = '';
  }
  const kept = book && paperHead(pre);
  if (kept) [journal, issue, running] = kept;
  const envOf = (name: string) => new RegExp(`\\\\begin\\{${name}\\}([\\s\\S]*?)\\\\end\\{${name}\\}`).exec(body);
  const abs = envOf('abstract'),
    kw = envOf('IEEEkeywords') ?? envOf('keywords');
  for (const m of [abs, kw]) if (m) body = body.replace(m[0], '\n\n');
  for (const c of ['title', 'author', 'date', 'markboth', 'IEEEtitleabstractindextext']) {
    const m = new RegExp(`\\\\${c}\\s*(?:\\[[^\\]]*\\])?\\s*\\{`).exec(body);
    if (!m) continue;
    let [, e] = group(body, m.index + m[0].length - 1);
    if (c === 'markboth') e = arg(body, e)[1];
    body = body.slice(0, m.index) + body.slice(e);
  }
  body = body.replace(/\\suppressfloats(\[\w\])?/g, '');
  // The nomencl package collects symbols from all over the paper and prints them in one place.
  if (/\\printnomenclature(?![a-zA-Z])/.test(body)) {
    const items: string[] = [];
    for (;;) {
      const m = /\\nomenclature(?![a-zA-Z])/.exec(body);
      if (!m) break;
      const e0 = opt(body, m.index + m[0].length)[1],
        [a, e1] = arg(body, e0),
        [b, e] = arg(body, e1);
      items.push(`\\item[{${a}}] ${b}`);
      body = body.slice(0, m.index) + body.slice(e).replace(/^[ \t]*\n(?=[ \t]*\S)/, ' ');
    }
    body = body.replace(/\\printnomenclature(\[[^\]]*\])?/, () =>
      items.length
        ? `\n\\${book ? 'chapter' : 'section'}*{Nomenclature}\n\\begin{IEEEdescription}\n${items.join('\n')}\n\\end{IEEEdescription}\n`
        : '',
    );
  }
  const pub = /\\IEEEpubid\s*\{/.exec(full);
  if (pub && !setup.firstFooter)
    setup.firstFooter = plainFromLatex(
      group(full, pub.index + pub[0].length - 1)[0].replace(
        /\\(?:makebox|hspace)\*?\s*(?:\[[^\]]*\]|\{\\?[\d.\w]*\})*/g,
        '',
      ),
    );
  body = body.replace(/\\IEEEpubid(adjcol)?\s*(\{(?:[^{}]|\{[^{}]*\})*\})?/g, '');
  title = title.replace(/^\s*\\papertitle\s*/, '');
  if (title.trim() === '~') title = '';

  const bibitems: PMNode[] = [],
    bios: PMNode[] = [];
  const cited: string[] = [];
  let appendix = false,
    wantBib = false;
  /** The chapters of the front and back matter of a book have no numbers. */
  let matter = '';
  const paras = (t: string, out: PMNode[]) => {
    for (const p of t.split(/\n[ \t]*\n+|\\par\b/)) {
      const [u, tc] = takeChange(p);
      if (LAYOUT.test(u)) {
        out.push(N.raw_block.create({ latex: u.trim(), tc }));
        continue;
      }
      if (/^\s*\\emptyline\s*$/.test(u)) {
        out.push(N.paragraph.create({ tc }));
        continue;
      }
      const f = inl(u);
      if (f.size) out.push(N.paragraph.create({ tc }, f));
    }
  };

  function blocks(s: string, inList = false): PMNode[] {
    const out: PMNode[] = [];
    let textStart = 0,
      i = 0;
    let pending: { tc: Change; at: number } | null = null;
    const settle = () => {
      if (pending && out.length > pending.at) {
        const n = out[pending.at];
        out[pending.at] = n.type.create({ ...n.attrs, tc: pending.tc }, n.content, n.marks);
        pending = null;
      }
    };
    const flush = (to: number) => {
      paras(s.slice(textStart, to), out);
    };
    while (i < s.length) {
      if (s[i] === '$' && s[i + 1] === '$') {
        const e = s.indexOf('$$', i + 2);
        if (e < 0) break;
        flush(i);
        out.push(equationNode(s.slice(i + 2, e), '[', labels));
        i = textStart = e + 2;
        settle();
        continue;
      }
      if (s[i] === '$') {
        i = endMath(s, i + 1) + 1;
        continue;
      }
      if (s[i] !== '\\') {
        i++;
        continue;
      }
      if (s[i + 1] === '(') {
        const e = s.indexOf('\\)', i);
        if (e > 0) {
          i = e + 2;
          continue;
        }
      }
      if (s[i + 1] === '[') {
        const e = s.indexOf('\\]', i);
        if (e < 0) break;
        flush(i);
        out.push(equationNode(s.slice(i + 2, e), '[', labels));
        i = textStart = e + 2;
        continue;
      }
      settle();
      const m = /^\\([a-zA-Z]+)(\*?)/.exec(s.slice(i, i + 40));
      if (!m) {
        i += 2;
        continue;
      }
      const [all, name, star] = m;
      if (name === 'tcblock') {
        flush(i);
        const [k, e1] = arg(s, i + all.length);
        const [au, e2] = arg(s, e1);
        const [date, e] = arg(s, e2);
        pending = { tc: changeOf(k, au, date), at: out.length };
        i = textStart = e;
        continue;
      }
      const level = book
        ? ({ part: 1, chapter: 1, unnumchapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 4 }[name] ??
          0)
        : ['section', 'subsection', 'subsubsection', 'paragraph'].indexOf(name) + 1;
      if (level && !inList) {
        flush(i);
        const [, e0] = opt(s, i + all.length);
        let [g, e] = arg(s, e0);
        const lb: string[] = [];
        g = g.replace(/\\label\s*\{([^}]*)\}/g, (_, l) => {
          lb.push(l);
          return '';
        });
        for (;;) {
          const l = /^\s*\\label\s*\{([^}]*)\}/.exec(s.slice(e));
          if (!l) break;
          lb.push(l[1]);
          e += l[0].length;
        }
        const tp = /^\s*(?=\\tcpar\{)/.exec(s.slice(e));
        let tc: Change | null = null;
        if (tp) {
          const from = e + tp[0].length;
          let to = arg(s, from + 6)[1];
          to = arg(s, arg(s, to)[1])[1];
          tc = takeChange(s.slice(from, to))[1];
          e = to;
        }
        let marks = '';
        if (book)
          for (;;) {
            const x = /^[ \t]*\n?(\\index\{(?:[^{}]|\{[^{}]*\})*\})\\label\{ix:\d+\}/.exec(s.slice(e));
            if (!x) break;
            marks += x[1];
            e += x[0].length;
          }
        const id = lb[0] ?? newId('sec');
        for (const l of lb) labels.set(l, id);
        out.push(
          N.heading.create(
            {
              level,
              id,
              style:
                name === 'part'
                  ? 'part'
                  : star || name === 'unnumchapter' || (level === 1 && /[fb]/.test(matter))
                    ? 'star'
                    : appendix && level === 1
                      ? 'appendix'
                      : 'num',
              tc,
            },
            inl(g + marks),
          ),
        );
        i = textStart = e;
        continue;
      }
      if (book && /^(front|main|back)matter$/.test(name)) {
        flush(i);
        matter = name[0];
        i = textStart = i + all.length;
        continue;
      }
      // The contents are made from the headings.
      if (book && /^(addcontentsline|markboth|markright)$/.test(name)) {
        flush(i);
        i += all.length;
        for (let k = { addcontentsline: 3, markboth: 2, markright: 1 }[name]!; k > 0; k--) i = arg(s, i)[1];
        textStart = i;
        continue;
      }
      if (name === 'appendices' || name === 'appendix' || name === 'appendixes') {
        flush(i);
        appendix = true;
        i = textStart = i + all.length;
        continue;
      }
      if (name === 'bibliography') {
        flush(i);
        wantBib = true;
        i = textStart = arg(s, i + all.length)[1];
        continue;
      }
      if (name !== 'begin') {
        i += all.length;
        continue;
      }
      const [env, after] = arg(s, i + all.length);
      const close = matchEnd(s, after, env);
      if (close < 0) {
        i = after;
        continue;
      }
      flush(i);
      const inner = s.slice(after, close),
        next = close + `\\end{${env}}`.length,
        base = env.replace('*', '');
      let node: PMNode | PMNode[] | null = null;
      if (/^(equation|align|alignat|gather|multline|eqnarray|displaymath|math|flalign|IEEEeqnarray)$/.test(base)) {
        let b = inner;
        if (base === 'alignat') b = b.replace(/^\s*\{\d+\}/, '');
        if (base === 'multline') b = `\\begin{gathered}${b}\\end{gathered}`;
        node = /^(align|alignat|flalign|gather|eqnarray|IEEEeqnarray)$/.test(env)
          ? numberedLines(b).map((x) => equationNode(x, env, labels))
          : equationNode(b, base === 'displaymath' ? '[' : env, labels);
      } else if (base === 'subequations') node = blocks(inner);
      else if (base === 'figure')
        node = figureNode(
          opt(inner, 0)[0] !== null ? inner.slice(opt(inner, 0)[1]) : inner,
          env.endsWith('*'),
          labels,
          subs,
          asset,
          book,
          opts.left,
          book || oneColumn,
        );
      else if (base === 'table') {
        node = tableNode(inner, env.endsWith('*'), labels);
        const last = out.at(-1);
        // Our own page-long pieces of one table.
        if (node && /\\tablecont\b/.test(inner) && last?.type.name === 'table_block') {
          const head = Number(/\\tablelook\{\w*\}\{(\d+)\}/.exec(inner)?.[1] ?? 0);
          const rows: PMNode[] = [];
          last.child(1).forEach((x) => rows.push(x));
          (node as PMNode).child(1).forEach((x, _o, k) => {
            if (k >= head) rows.push(x);
          });
          out[out.length - 1] = last.copy(Fragment.from([last.child(0), last.child(1).copy(Fragment.fromArray(rows))]));
          node = [];
        }
      } else if (base === 'parfmt') {
        const [f, e] = arg(inner, 0);
        const at: Record<string, unknown> = {};
        for (const kv of f.split(',')) {
          const [k, v] = kv.split('=');
          if (k === 'align') at.align = v;
          else if (k === 'line') at.line = v;
          else if (k === 'lead') at.line = `${v}pt`;
          else if (k !== 'auto') at[k] = Number(v);
        }
        node = blocks(inner.slice(e), inList).map((x) =>
          x.type.name === 'paragraph' ? N.paragraph.create({ ...x.attrs, ...at }, x.content) : x,
        );
      } else if (base === 'itemize' || base === 'enumerate' || base === 'IEEEitemize' || base === 'IEEEenumerate') {
        const items = splitItems(opt(inner, 0)[0] !== null ? inner.slice(opt(inner, 0)[1]) : inner).map((t) => {
          let kids = blocks(t, true).filter((k) =>
            ['paragraph', 'equation', 'bullet_list', 'ordered_list'].includes(k.type.name),
          );
          if (kids[0]?.type.name !== 'paragraph') kids = [N.paragraph.create(), ...kids];
          return N.list_item.create(null, kids);
        });
        node = items.length ? N[/itemize/.test(base) ? 'bullet_list' : 'ordered_list'].create(null, items) : [];
      } else if (
        base === 'IEEEdescription' ||
        (base === 'description' && NOMEN.test(out.at(-1)?.type.name === 'heading' ? out.at(-1)!.textContent : ''))
      )
        node = nomenNode(inner);
      else if (base === 'theindex') node = [];
      else if (base === 'thebibliography' || base === 'sparerefs') {
        const b = base === 'sparerefs' ? inner : inner.slice(arg(inner, 0)[1]);
        node = [];
        for (const part of b.split(/\\bibitem\b/).slice(1)) {
          const [, e0] = opt(part, 0);
          const [key, e] = arg(part, e0);
          const id = bookKey(key);
          if (!book || !bibitems.some((x) => x.attrs.id === id))
            bibitems.push(
              N.bibitem.create(
                { id },
                inl(part.slice(e).replace(/\\(BIBentry\w+|newblock|hskip[^\\]*|providecommand[^\n]*)/g, '')),
              ),
            );
        }
      } else if (base === 'IEEEbiography' || base === 'IEEEbiographynophoto') {
        const [o, e0] = opt(inner, 0);
        const [nm, e] = arg(inner, e0);
        const ph = /\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(o ?? '')?.[1];
        bios.push(
          N.biography.create({ photo: ph ? asset(ph) : '' }, [
            N.bio_name.create(null, inl(nm)),
            N.bio_text.create(null, inl(inner.slice(e))),
          ]),
        );
        node = [];
      } else if (
        /^(center|flushleft|flushright|IEEEproof|proof|spacing|small|quote|quotation)$/.test(base) &&
        !/proof/i.test(base)
      )
        node = blocks(inner);
      if (node === null) node = N.raw_block.create({ latex: s.slice(i, next) });
      out.push(...(Array.isArray(node) ? node : [node]));
      i = textStart = next;
      settle();
    }
    flush(s.length);
    settle();
    return out;
  }
  let content = blocks(body);
  if (!content.length) content = [N.paragraph.create()];
  const front = [
    N.title.create(null, inl(title)),
    N.authors.create(null, inl(author.replace(/\n/g, ' '))),
    N.thanks.create(null, thanks.length ? thanks.map((t) => N.paragraph.create(null, inl(t))) : N.paragraph.create()),
    N.abstract.create(null, inl(abs?.[1] ?? '')),
    N.keywords.create(null, inl(kw?.[1] ?? '')),
  ];
  // Several labels can name one object (align rows); point references at the survivor.
  const remap = (n: PMNode): PMNode => {
    if (n.type.name === 'citation') {
      cited.push(...n.attrs.ids);
      return n;
    }
    if (n.type.name === 'crossref') {
      const t = labels.get(n.attrs.target);
      return t && t !== n.attrs.target
        ? N.crossref.create(
            { ...n.attrs, target: t, sub: n.attrs.sub || (subs.get(n.attrs.target) ?? '') },
            null,
            n.marks,
          )
        : n;
    }
    const alone = n.type.name === 'raw_inline' && /^\\subref\*?\s*\{([^}]*)\}$/.exec(n.attrs.latex);
    if (alone && subs.has(alone[1])) return schema.text(`(${subs.get(alone[1])})`, n.marks);
    if (n.isLeaf) return n;
    const kids: PMNode[] = [];
    n.forEach((c) => kids.push(remap(c)));
    return n.copy(Fragment.fromArray(kids));
  };
  const head = front.map(remap),
    main = content.map(remap);
  if (wantBib && !bibitems.length && opts.bib) bibitems.push(...opts.bib([...new Set(cited)]));
  const l = slim(setup);
  const attrs = {
    ...(Object.keys(l).length ? { layout: l } : {}),
    ...(journal || mb || book ? { journal } : {}),
    ...(mb || book ? { issue } : {}),
    running,
    preamble,
  };
  const made = N.doc.create(attrs, [...head, ...main, N.bibliography.create(null, bibitems), ...bios.map(remap)]);
  let held = false;
  made.descendants((n) => {
    if (n.type.name === 'footnote' && n.attrs.text.includes('\uE000')) held = true;
    if (n.type.name === 'figure' && n.attrs.images.some((i: FigImage) => i.sub.includes('\uE000'))) held = true;
    return !held;
  });
  if (!held) return made;
  const num = computeNumbering(made);
  const told = (s: string, pos: number) =>
    s.replace(/\uE000([brc])([^|]*)\|([^\uE001]*)\uE001/g, (_m: string, k: string, sf: string, id: string) =>
      k === 'c'
        ? citeText(id.split(','), citesAt(num, pos))
        : refText(num.targets.get(labels.get(id) ?? id), k === 'b') + (sf || (subs.has(id) ? `(${subs.get(id)})` : '')),
    );
  const fill = (n: PMNode, pos: number): PMNode => {
    if (n.type.name === 'footnote') return N.footnote.create({ text: told(n.attrs.text, pos) }, null, n.marks);
    if (n.type.name === 'figure')
      n = n.type.create(
        { ...n.attrs, images: n.attrs.images.map((i: FigImage) => ({ ...i, sub: told(i.sub, pos) })) },
        n.content,
        n.marks,
      );
    if (n.isLeaf) return n;
    const kids: PMNode[] = [];
    n.forEach((c, o) => kids.push(fill(c, pos + 1 + o)));
    return n.copy(Fragment.fromArray(kids));
  };
  return fill(made, -1);
}
function matchEnd(s: string, i: number, env: string): number {
  const o = `\\begin{${env}}`,
    c = `\\end{${env}}`;
  let d = 1;
  while (i < s.length) {
    const e = s.indexOf(c, i),
      b = s.indexOf(o, i);
    if (e < 0) return -1;
    if (b >= 0 && b < e) {
      d++;
      i = b + o.length;
    } else {
      if (!--d) return e;
      i = e + c.length;
    }
  }
  return -1;
}
/** Drops empty groups our export adds to protect a leading bracket. */
function splitItems(s: string): string[] {
  const out: string[] = [];
  let d = 0,
    start = -1;
  const re = /\\(begin|end|item)\b(\s*\[[^\]]*\])?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m[1] === 'begin') d++;
    else if (m[1] === 'end') d--;
    else if (!d) {
      if (start >= 0) out.push(s.slice(start, m.index));
      start = re.lastIndex;
    }
  }
  if (start >= 0) out.push(s.slice(start));
  return out;
}
/** The journal line and running header that a book keeps from when it was a paper; see prelude.ts. */
function paperHead(pre: string): string[] | null {
  try {
    const v = (JSON.parse(/^% paper-editor: (\{.*\})$/m.exec(pre)?.[1] ?? '{}') as { paperHead?: unknown }).paperHead;
    return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'string') ? (v as string[]) : null;
  } catch {
    return null;
  }
}
/** Page setup from our own comment, or guessed from the class of someone else's paper. */
function readSetup(pre: string): Partial<Layout> {
  const own = /^% paper-editor: (\{.*\})$/m.exec(pre)?.[1];
  const cls = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(stripComments(pre));
  const out: Partial<Layout> = {};
  if (/a4paper/.test(cls?.[1] ?? '')) out.paper = 'a4';
  if (/TIE$/.test(cls?.[2] ?? '')) {
    out.look = 'tie';
    out.pageNum = 'none';
    out.journal = 'tie';
  } else if (cls?.[2] === 'ieeecolor') {
    out.look = 'tii';
    out.journal = 'tii';
  } else if (/^(book|report|memoir|scrbook|scrreprt)$/.test(cls?.[2] ?? '')) out.look = 'book';
  if (own)
    try {
      const j = JSON.parse(own) as Record<string, unknown>;
      for (const [k, v] of Object.entries(DEFAULT_LAYOUT))
        if (typeof j[k] === typeof v) (out as Record<string, unknown>)[k] = j[k];
    } catch {
      /* a damaged line only loses page setup */
    }
  return out;
}
const HAVE = new Set([
  'nomencl',
  'CJKutf8',
  'CJK',
  'CJKulem',
  'ulem',
  'cancel',
  'colortbl',
  'generic',
  'lipsum',
  'flushend',
  'fontenc',
  'inputenc',
  'amsmath',
  'amssymb',
  'amsfonts',
  'bm',
  'cite',
  'graphicx',
  'xcolor',
  'color',
  'booktabs',
  'multirow',
  'array',
  'subfig',
  'textcomp',
  'url',
  'hyperref',
  'subfigure',
  'subcaption',
  'caption',
  'epsfig',
  'epstopdf',
  'times',
  'mathptmx',
  'balance',
]);
function foreignPreamble(pre: string): string {
  const out: string[] = [];
  let i = 0;
  while ((i = pre.indexOf('\\', i)) >= 0) {
    const m = /^\\([a-zA-Z@]+)\*?/.exec(pre.slice(i, i + 40));
    if (!m) {
      i += 2;
      continue;
    }
    let e = i + m[0].length;
    const start = i;
    if (
      /^(re)?newcommand$|^providecommand$|^DeclareMathOperator$|^def$|^newtheorem$|^DeclareSIUnit$|^usepackage$|^newenvironment$/.test(
        m[1],
      )
    ) {
      if (m[1] === 'def') {
        e = pre.indexOf('{', e);
        if (e < 0) break;
        e = group(pre, e)[1];
      } else
        for (;;) {
          const j = skip(pre, e);
          if (pre[j] === '{') e = group(pre, j)[1];
          else if (pre[j] === '[') e = group(pre, j, '[', ']')[1];
          else if (
            pre[j] === '\\' &&
            m[1] !== 'usepackage' &&
            (e === start + m[0].length || (m[1] === 'DeclareSIUnit' && pre[e - 1] === ']'))
          )
            e = j + /^\\([a-zA-Z@]+|.)/.exec(pre.slice(j))![0].length;
          else break;
        }
      let text = pre.slice(start, e);
      if (m[1] === 'usepackage') {
        const names =
          /\{([^}]*)\}/
            .exec(text)?.[1]
            .split(',')
            .map((x) => x.trim())
            .filter((x) => x && !HAVE.has(x)) ?? [];
        text = names.length ? text.replace(/\{[^}]*\}/, `{${names.join(',')}}`) : '';
      }
      if (text) out.push(text);
    }
    i = e;
  }
  return out.join('\n');
}
/** Simple macros from the preamble, so the editor can render equations that use them. */
export function katexMacros(preamble: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of preamble.matchAll(
    /\\(?:re)?(?:newcommand|providecommand)\*?\s*\{?(\\[a-zA-Z]+)\}?\s*(?:\[\d\])?\s*(?=\{)/g,
  ))
    out[m[1]] = group(preamble, m.index! + m[0].length)[0];
  for (const m of preamble.matchAll(/\\DeclareMathOperator(\*?)\s*\{?(\\[a-zA-Z]+)\}?\s*\{([^}]*)\}/g))
    out[m[2]] = `\\operatorname${m[1]}{${m[3]}}`;
  return out;
}
