/** Unicode ↔ LaTeX for characters people type in running text. */
const math: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ϑ: 'vartheta', ι: 'iota', κ: 'kappa',
  λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'varphi', ϕ: 'phi', χ: 'chi',
  ψ: 'psi', ω: 'omega', Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
  '≤': 'leq', '≥': 'geq', '≠': 'neq', '≈': 'approx', '≡': 'equiv', '∝': 'propto', '∞': 'infty', '→': 'rightarrow', '←': 'leftarrow',
  '↔': 'leftrightarrow', '⇒': 'Rightarrow', '⇔': 'Leftrightarrow', '∑': 'sum', '∏': 'prod', '∫': 'int', '∂': 'partial', '∇': 'nabla', '√': 'surd', '∈': 'in',
  '∉': 'notin', '⊂': 'subset', '∩': 'cap', '∪': 'cup', '∀': 'forall', '∃': 'exists', '∠': 'angle', '⊥': 'perp', '∥': 'parallel',
  '⋅': 'cdot', '−': '-', '∓': 'mp', '≪': 'll', '≫': 'gg', '∼': 'sim', '≅': 'cong', '⊕': 'oplus', '⊗': 'otimes', '′': 'prime', '⋯': 'cdots', '★': 'star', '↑': 'uparrow', '↓': 'downarrow',
};
const text: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_',
  '^': '\\textasciicircum{}', '~': '\\textasciitilde{}', '<': '\\textless{}', '>': '\\textgreater{}', '|': '\\textbar{}',
  '“': '``', '”': "''", '‘': '`', '’': "'", '–': '--', '—': '---', '…': '\\ldots{}', '\u00a0': '~', '\u202f': '\\,', '\u2009': '\\,', '\u00ad': '\\-', '\u200b': '',
  '°': '\\textdegree{}', '±': '\\textpm{}', '×': '\\texttimes{}', '÷': '\\textdiv{}', µ: '\\textmu{}', '·': '\\textperiodcentered{}', '•': '\\textbullet{}',
  '©': '\\textcopyright{}', '®': '\\textregistered{}', '™': '\\texttrademark{}', '€': '\\texteuro{}', '§': '\\S{}', '¶': '\\P{}', '†': '\\dag{}', '‡': '\\ddag{}',
  '½': '\\textonehalf{}', '¼': '\\textonequarter{}', '¾': '\\textthreequarters{}', '²': '\\textsuperscript{2}', '³': '\\textsuperscript{3}', '¹': '\\textsuperscript{1}', '″': '\\ensuremath{^{\\prime\\prime}}',
  '\u2010': '-', '\u2011': '-', '\u2012': '--', 'ﬁ': 'fi', 'ﬂ': 'fl', '"': "''", '\u2126': '\\ensuremath{\\Omega}', '\u2028': ' ',
};
for (const [c, m] of Object.entries(math)) text[c] = `\\ensuremath{${m === '-' ? '-' : '\\' + m}}`;

const known = (c: string) => c in text || /[\x20-\x7e\u00a1-\u017f]/.test(c);

export function escapeText(s: string, unsupported?: Set<string>): string {
  let out = '';
  // Keep typed hyphens apart so LaTeX does not turn them into dashes.
  for (const c of s.normalize('NFC')) {
    if (c === '-' && out.endsWith('-')) { out += '{}-'; continue; }
    if (c in text) out += text[c];
    else if (known(c)) out += c;
    else if (/\s/.test(c)) out += ' ';
    else { unsupported?.add(c); out += '?'; }
  }
  return out.replace(/ {2,}/g, ' ');
}

/** Command name → character, for reading LaTeX. */
export const commandChars: Record<string, string> = {
  textbackslash: '\\', textasciicircum: '^', textasciitilde: '~', textless: '<', textgreater: '>', textbar: '|', ldots: '…', dots: '…', textellipsis: '…',
  textdegree: '°', textpm: '±', texttimes: '×', textdiv: '÷', textmu: 'µ', textperiodcentered: '·', textbullet: '•', textcopyright: '©', copyright: '©',
  textregistered: '®', texttrademark: '™', texteuro: '€', S: '§', P: '¶', dag: '†', ddag: '‡', textonehalf: '½', textonequarter: '¼', textthreequarters: '¾',
  textendash: '–', textemdash: '—', textquotedblleft: '“', textquotedblright: '”', textquoteleft: '‘', textquoteright: '’',
  aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ss: 'ß', oe: 'œ', OE: 'Œ', i: 'ı', j: 'ȷ', LaTeX: 'LaTeX', TeX: 'TeX',
};
export const mathChars: Record<string, string> = Object.fromEntries(Object.entries(math).filter(([, m]) => m !== '-').map(([c, m]) => [m, c]));
export const accents: Record<string, string> = {
  "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331',
};
