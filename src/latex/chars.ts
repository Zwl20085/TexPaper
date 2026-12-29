import glyphs from '../data/glyphs.json';
import hanzi from '../data/hanzi.json';
export const GLYPHS = glyphs as unknown as Record<string, [number, string]>;
/** Symbols the TeX fonts lack are drawn from an outline. */
export const glyphOf = (c: string): string => {
  const k = c.codePointAt(0)!.toString(16).toUpperCase();
  return Object.hasOwn(GLYPHS, k) ? k : '';
};

/** Unicode ↔ LaTeX for characters people type in running text and in equations. */
const math: Record<string, string> = {
  '≤': 'leq',
  '≥': 'geq',
  '≠': 'neq',
  '≈': 'approx',
  '≡': 'equiv',
  '∝': 'propto',
  '∞': 'infty',
  '→': 'rightarrow',
  '←': 'leftarrow',
  '↔': 'leftrightarrow',
  '⇒': 'Rightarrow',
  '⇐': 'Leftarrow',
  '⇔': 'Leftrightarrow',
  '↦': 'mapsto',
  '⟶': 'longrightarrow',
  '∑': 'sum',
  '∏': 'prod',
  '∫': 'int',
  '∮': 'oint',
  '∂': 'partial',
  '∇': 'nabla',
  '√': 'surd',
  '∈': 'in',
  '∉': 'notin',
  '∋': 'ni',
  '⊂': 'subset',
  '⊃': 'supset',
  '⊆': 'subseteq',
  '⊇': 'supseteq',
  '∖': 'setminus',
  '∩': 'cap',
  '∪': 'cup',
  '∀': 'forall',
  '∃': 'exists',
  '∅': 'emptyset',
  '∠': 'angle',
  '⊥': 'perp',
  '∥': 'parallel',
  '‖': 'Vert',
  '∣': 'mid',
  '⋅': 'cdot',
  '−': '-',
  '∓': 'mp',
  '≪': 'll',
  '≫': 'gg',
  '∼': 'sim',
  '≃': 'simeq',
  '≅': 'cong',
  '≜': 'triangleq',
  '⊕': 'oplus',
  '⊗': 'otimes',
  '⊙': 'odot',
  '′': 'prime',
  '⋯': 'cdots',
  '⋮': 'vdots',
  '⋱': 'ddots',
  '★': 'star',
  '↑': 'uparrow',
  '↓': 'downarrow',
  '↕': 'updownarrow',
  '∴': 'therefore',
  '∵': 'because',
  '∧': 'wedge',
  '∨': 'vee',
  '¬': 'neg',
  '⟨': 'langle',
  '⟩': 'rangle',
  '⌈': 'lceil',
  '⌉': 'rceil',
  '⌊': 'lfloor',
  '⌋': 'rfloor',
  ℓ: 'ell',
  ℏ: 'hbar',
  ħ: 'hbar',
  ℜ: 'Re',
  ℑ: 'Im',
  '∘': 'circ',
  '∗': 'ast',
  '⪅': 'lessapprox',
  '⪆': 'gtrapprox',
  '≲': 'lesssim',
  '≳': 'gtrsim',
  '■': 'blacksquare',
  '□': 'square',
  '▲': 'blacktriangle',
  '△': 'triangle',
  '▼': 'blacktriangledown',
  '▽': 'triangledown',
  '▶': 'blacktriangleright',
  '◆': 'blacklozenge',
  '◇': 'lozenge',
  '○': 'bigcirc',
  '✓': 'checkmark',
  '✔': 'checkmark',
};
/** Greek letters: math command, and the key that selects the glyph in an LGR text font. */
const GREEK: Record<string, [string, string]> = {
  α: ['alpha', 'a'],
  β: ['beta', 'b'],
  γ: ['gamma', 'g'],
  δ: ['delta', 'd'],
  ε: ['varepsilon', 'e'],
  ζ: ['zeta', 'z'],
  η: ['eta', 'h'],
  θ: ['theta', 'j'],
  ι: ['iota', 'i'],
  κ: ['kappa', 'k'],
  λ: ['lambda', 'l'],
  μ: ['mu', 'm'],
  ν: ['nu', 'n'],
  ξ: ['xi', 'x'],
  ο: ['', 'o'],
  π: ['pi', 'p'],
  ρ: ['rho', 'r'],
  σ: ['sigma', 'sv'],
  ς: ['varsigma', 'c'],
  τ: ['tau', 't'],
  υ: ['upsilon', 'u'],
  φ: ['varphi', 'f'],
  χ: ['chi', 'q'],
  ψ: ['psi', 'y'],
  ω: ['omega', 'w'],
  Α: ['', 'A'],
  Β: ['', 'B'],
  Γ: ['Gamma', 'G'],
  Δ: ['Delta', 'D'],
  Ε: ['', 'E'],
  Ζ: ['', 'Z'],
  Η: ['', 'H'],
  Θ: ['Theta', 'J'],
  Ι: ['', 'I'],
  Κ: ['', 'K'],
  Λ: ['Lambda', 'L'],
  Μ: ['', 'M'],
  Ν: ['', 'N'],
  Ξ: ['Xi', 'X'],
  Ο: ['', 'O'],
  Π: ['Pi', 'P'],
  Ρ: ['', 'R'],
  Σ: ['Sigma', 'S'],
  Τ: ['', 'T'],
  Υ: ['Upsilon', 'U'],
  Φ: ['Phi', 'F'],
  Χ: ['', 'Q'],
  Ψ: ['Psi', 'Y'],
  Ω: ['Omega', 'W'],
};
/** Look-alikes drawn with another character's glyph; the file still keeps the one typed. */
const ALIAS: Record<string, string> = {
  '∆': 'Δ',
  '\u2126': 'Ω',
  '\u212a': 'K',
  '\u212b': 'Å',
  '∙': '·',
  '・': '·',
  '●': '•',
  '。': '.',
  '、': ',',
  '「': '“',
  '」': '”',
  '《': '“',
  '》': '”',
  '【': '[',
  '】': ']',
  '～': '~',
  '∶': ':',
  '―': '—',
  '✗': '×',
  '✕': '×',
  '\ufeff': '',
  '\u2060': '',
  '\u200c': '',
  '\u200d': '',
  '\u200e': '',
  '\u200f': '',
};
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ',
  SUPN = '0123456789+-=()ni',
  SUB = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₙₘₖᵢⱼ',
  SUBN = '0123456789+-=()aeoxnmkij';
const script = (c: string): [string, string] | null => {
  const a = SUP.indexOf(c);
  if (a >= 0) return ['superscript', SUPN[a]];
  const b = SUB.indexOf(c);
  return b >= 0 ? ['subscript', SUBN[b]] : null;
};

const text: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '#': '\\#',
  '%': '\\%',
  _: '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
  '“': '``',
  '”': "''",
  '‘': '`',
  '’': "'",
  '`': '\\textasciigrave{}',
  '–': '--',
  '—': '---',
  '…': '\\ldots{}',
  '\u00a0': '~',
  '\u202f': '\\,',
  '\u2003': '\\quad{}',
  '\u2009': '\\,',
  '\u00ad': '\\-',
  '\u200b': '',
  '°': '\\textdegree{}',
  '±': '\\textpm{}',
  '×': '\\texttimes{}',
  '÷': '\\textdiv{}',
  µ: '\\textmu{}',
  '·': '\\textperiodcentered{}',
  '•': '\\textbullet{}',
  '©': '\\textcopyright{}',
  '®': '\\textregistered{}',
  '™': '\\texttrademark{}',
  '€': '\\texteuro{}',
  '§': '\\S{}',
  '¶': '\\P{}',
  '†': '\\dag{}',
  '‡': '\\ddag{}',
  '‰': '\\textperthousand{}',
  '½': '\\textonehalf{}',
  '¼': '\\textonequarter{}',
  '¾': '\\textthreequarters{}',
  '²': '\\textsuperscript{2}',
  '³': '\\textsuperscript{3}',
  '¹': '\\textsuperscript{1}',
  '″': '\\ensuremath{^{\\prime\\prime}}',
  '¨': '\\textasciidieresis{}',
  '¯': '\\textasciimacron{}',
  '´': '\\textasciiacute{}',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '--',
  ﬁ: 'fi',
  ﬂ: 'fl',
  '"': "''",
  '\u2028': ' ',
};
for (const [c, m] of Object.entries(math)) text[c] = `\\ensuremath{${m === '-' ? '-' : '\\' + m}}`;
/** Not in the T1 encoding, although Latin. */
const NO_T1 = /[ĦĸĿŀŉŦŧſ]/;
const known = (c: string) => Object.hasOwn(text, c) || (/[\x20-\x7e\u00a1-\u017f]/.test(c) && !NO_T1.test(c));

const HAN = /\p{Script=Han}/u,
  WIDE = /[\u3001-\u3011\u3014-\u301b\uff01-\uff5e]/;
/** The Chinese font has this character. */
const printed = (c: string) => {
  const k = c.codePointAt(0)!,
    b = k < 65536 ? (hanzi as Record<string, string>)[(k >> 8).toString(16).padStart(2, '0')] : undefined;
  return !!b && !!(atob(b).charCodeAt((k & 255) >> 3) & (1 << (k & 7)));
};
/** The longest piece from here on that the Chinese font can set. Full-width marks belong to it beside Chinese characters only. */
function chinese(cs: string[], i: number): string {
  let j = i,
    han = i > 0 && HAN.test(cs[i - 1]);
  for (; j < cs.length && (HAN.test(cs[j]) || WIDE.test(cs[j])) && printed(cs[j]); j++) if (HAN.test(cs[j])) han = true;
  return han ? cs.slice(i, j).join('') : '';
}

/** What is drawn in place of a character the font lacks, or null when nothing suits. */
function substitute(c: string): string | null {
  if (Object.hasOwn(ALIAS, c)) return ALIAS[c];
  const k = c.normalize('NFKC');
  return k !== c && [...k].every((x) => known(x) || x in GREEK) ? k : null;
}
/** Word gets half-width punctuation too, so both outputs agree. */
export const wordText = (s: string) => s.replace(/[\uff01-\uff5e。、]/g, (c) => substitute(c) ?? c);

// Pairs that TeX would fuse into another character.
const LIGATURE = /(?:[`',]$)|[?!]$/;
function add(out: string, piece: string): string {
  const a = out.at(-1),
    b = piece[0];
  if (LIGATURE.test(out) && ((a === b && a !== '?' && a !== '!') || (b === '`' && (a === '?' || a === '!'))))
    return out + '{}' + piece;
  return out + piece;
}

export function escapeText(s: string, unsupported?: Set<string>): string {
  let out = '';
  const cs = [...s.normalize('NFC')];
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (c in GREEK) {
      let g = '';
      while (cs[i] in GREEK) g += GREEK[cs[i++]][1];
      i--;
      out += `\\textgk{${g}}`;
      continue;
    }
    // Keep typed hyphens apart so LaTeX does not turn them into dashes.
    if (c === '-' && out.endsWith('-')) {
      out += '{}-';
      continue;
    }
    if (Object.hasOwn(text, c)) {
      out = add(out, text[c]);
      continue;
    }
    if (known(c)) {
      out = add(out, c);
      continue;
    }
    if (/\s/.test(c)) {
      out += ' ';
      continue;
    }
    const zh = chinese(cs, i);
    if (zh) {
      out = add(out, zh);
      i += [...zh].length - 1;
      continue;
    }
    const gl = glyphOf(c);
    if (gl) {
      out += `\\usym{${gl}}`;
      if (cs[i + 1] === '\ufe0e' || cs[i + 1] === '\ufe0f') i++;
      continue;
    }
    const sc = script(c);
    if (sc) {
      out += `\\typed[\\text${sc[0]}{${sc[1] === '-' ? '\\ensuremath{-}' : sc[1]}}]{${c}}`;
      continue;
    }
    const sub = substitute(c);
    if (sub !== null) {
      out += `\\typed[{${escapeText(sub)}}]{${c}}`;
      continue;
    }
    // The file keeps characters the PDF font lacks, so saving never loses them.
    let run = c;
    unsupported?.add(c);
    while (
      cs[i + 1] &&
      cs[i + 1] > '\u017f' &&
      !known(cs[i + 1]) &&
      !(cs[i + 1] in GREEK) &&
      !/\s/.test(cs[i + 1]) &&
      !script(cs[i + 1]) &&
      substitute(cs[i + 1]) === null &&
      !(HAN.test(cs[i + 1]) && printed(cs[i + 1]))
    ) {
      run += cs[++i];
      unsupported?.add(cs[i]);
    }
    out += `\\typed{${run}}`;
  }
  // Several typed spaces stay several: the first is an ordinary space, the others are control spaces.
  return breakable(out.replace(/ {2,}/g, (x) => ' ' + '\\ '.repeat(x.length - 1)));
}
/** Lets long addresses and part numbers wrap inside a narrow column. */
const breakable = (s: string) =>
  s.replace(/[^\s~]{24,}/g, (w) =>
    /\\(ensuremath|typed|usym|text(gk|super|sub))/.test(w)
      ? w
      : w.replace(/(\\_|[/@.?=]|\\&)(?=[A-Za-z0-9])/g, '$1\\allowbreak '),
  );

const IN_TEXT = /\\(?:text|mbox|hbox|textrm|textbf|textit|textnormal|textsf)\s*\{/y;
/** Equation source with Unicode replaced by commands pdfTeX knows. */
export function mathToTex(s: string, unsupported?: Set<string>): string {
  let out = '';
  const cmd = (m: string, next: string | undefined) =>
    /^[a-zA-Z]+$/.test(m) ? `\\${m}${/[a-zA-Z]/.test(next ?? '') ? ' ' : ''}` : m;
  for (let i = 0; i < s.length;) {
    IN_TEXT.lastIndex = i;
    const t = IN_TEXT.exec(s);
    if (t) {
      let d = 1,
        j = i + t[0].length;
      const from = j;
      while (j < s.length && d) {
        if (s[j] === '\\') j++;
        else if (s[j] === '{') d++;
        else if (s[j] === '}') d--;
        j++;
      }
      out += t[0] + s.slice(from, j).replace(/[^\x00-\x7f]+/gu, (x) => escapeText(x, unsupported));
      i = j;
      continue;
    }
    const c = String.fromCodePoint(s.codePointAt(i)!);
    i += c.length;
    if (c < '\x80') {
      out += c;
      continue;
    }
    out += one(c, s[i]);
  }
  return out;
  function one(c: string, next: string | undefined): string {
    if (c in GREEK)
      return GREEK[c][0] ? cmd(GREEK[c][0], next) : `\\mathrm{${GREEK[c][1].replace('Q', 'X').replace('R', 'P')}}`;
    const fixed: Record<string, string> = {
      '′': "'",
      '″': "''",
      '×': 'times',
      '÷': 'div',
      '±': 'pm',
      '·': 'cdot',
      '•': 'bullet',
      '°': '{}^{\\circ}',
      µ: 'mu',
      '…': 'ldots',
      '–': '-',
      '—': '-',
      '“': '',
      '”': '',
      '‘': '',
      '’': "'",
      ϵ: 'epsilon',
      ϑ: 'vartheta',
      ϕ: 'phi',
      ϱ: 'varrho',
      ϖ: 'varpi',
      ℝ: '\\mathbb{R}',
      ℕ: '\\mathbb{N}',
      ℤ: '\\mathbb{Z}',
      ℂ: '\\mathbb{C}',
      '√': '\\surd ',
    };
    if (Object.hasOwn(fixed, c)) return cmd(fixed[c], next);
    if (Object.hasOwn(math, c)) return cmd(math[c], next);
    if (/\s/.test(c)) return ' ';
    const sc = script(c);
    if (sc) return `${sc[0] === 'superscript' ? '^' : '_'}{${sc[1]}}`;
    if (Object.hasOwn(ALIAS, c)) return [...ALIAS[c]].map((x) => (x < '\x80' ? x : one(x, next))).join('');
    const k = c.normalize('NFKC');
    if (k !== c) return [...k].map((x) => (x < '\x80' ? x : one(x, next))).join('');
    return `\\mbox{${escapeText(c, unsupported)}}`;
  }
}

/** Command name → character, for reading LaTeX. */
export const commandChars: Record<string, string> = {
  textbackslash: '\\',
  textasciicircum: '^',
  textasciitilde: '~',
  textasciigrave: '`',
  textless: '<',
  textgreater: '>',
  textbar: '|',
  ldots: '…',
  dots: '…',
  textellipsis: '…',
  textdegree: '°',
  degree: '°',
  textpm: '±',
  texttimes: '×',
  textdiv: '÷',
  textmu: 'µ',
  textperiodcentered: '·',
  textbullet: '•',
  textcopyright: '©',
  copyright: '©',
  textperthousand: '‰',
  textasciidieresis: '¨',
  textasciimacron: '¯',
  textasciiacute: '´',
  textregistered: '®',
  texttrademark: '™',
  texteuro: '€',
  S: '§',
  P: '¶',
  dag: '†',
  ddag: '‡',
  textonehalf: '½',
  textonequarter: '¼',
  textthreequarters: '¾',
  textohm: 'Ω',
  textendash: '–',
  textemdash: '—',
  textquotedblleft: '“',
  textquotedblright: '”',
  textquoteleft: '‘',
  textquoteright: '’',
  textquotesingle: "'",
  textunderscore: '_',
  quad: '\u2003',
  aa: 'å',
  AA: 'Å',
  ae: 'æ',
  AE: 'Æ',
  o: 'ø',
  O: 'Ø',
  l: 'ł',
  L: 'Ł',
  ss: 'ß',
  oe: 'œ',
  OE: 'Œ',
  i: 'ı',
  j: 'ȷ',
  LaTeX: 'LaTeX',
  TeX: 'TeX',
};
export const mathChars: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(math)
      .filter(([, m]) => m !== '-')
      .reverse()
      .map(([c, m]) => [m, c]),
  ),
  ...Object.fromEntries(
    Object.entries(GREEK)
      .filter(([, g]) => g[0])
      .map(([c, g]) => [g[0], c]),
  ),
  epsilon: 'ϵ',
  phi: 'ϕ',
  vartheta: 'ϑ',
  le: '≤',
  ge: '≥',
  ne: '≠',
  to: '→',
  pm: '±',
  times: '×',
  div: '÷',
  bullet: '•',
};
const LGR = Object.fromEntries(Object.entries(GREEK).map(([c, g]) => [g[1], c]));
/** Reads the argument of \textgk back into Greek letters. */
export const fromGreekKeys = (s: string) => s.replace(/sv|[a-zA-Z]/g, (k) => LGR[k] ?? (k === 's' ? 'σ' : k));
export const GREEK_NAMES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(GREEK)
      .filter(([, g]) => g[0])
      .map(([c, g]) => [g[0], c]),
  ),
  epsilon: 'ε',
  phi: 'φ',
};
/** Letters that Word stores as Latin text set in its Symbol font. */
const SYM: Record<string, string> = {
  ...Object.fromEntries([...'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'].map((c, i) => [String.fromCharCode(97 + i), c])),
  ...Object.fromEntries([...'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'].map((c, i) => [String.fromCharCode(65 + i), c])),
  '\xa3': '≤',
  '\xb3': '≥',
  '\xb1': '±',
  '\xb4': '×',
  '\xb9': '≠',
  '\xbb': '≈',
  '\xa5': '∞',
  '\xae': '→',
  '\xb0': '°',
  '\xb7': '•',
  '\xb8': '÷',
  '\xd7': '⋅',
  '\xd1': '∇',
  '\xb6': '∂',
  '\xe5': '∑',
  '\xf2': '∫',
  '\xce': '∈',
  '\xd6': '√',
  '\xd0': '∠',
  '\x27': '∋',
  '\x22': '∀',
  '\x24': '∃',
  '\x2d': '−',
};
export const fromSymbolFont = (s: string) =>
  [...s]
    .map((c) => {
      const p = c.codePointAt(0)!;
      return SYM[p >= 0xf000 && p <= 0xf0ff ? String.fromCharCode(p - 0xf000) : c] ?? c;
    })
    .join('');
export const accents: Record<string, string> = {
  "'": '\u0301',
  '`': '\u0300',
  '^': '\u0302',
  '"': '\u0308',
  '~': '\u0303',
  '=': '\u0304',
  '.': '\u0307',
  u: '\u0306',
  v: '\u030c',
  H: '\u030b',
  c: '\u0327',
  k: '\u0328',
  r: '\u030a',
  d: '\u0323',
  b: '\u0331',
};
