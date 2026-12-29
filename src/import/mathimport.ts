/** Office equations (OMML) and MathML → LaTeX. Works on trees from the HTML parser, where names are lower case and carry their prefix. */
import { mathToTex } from '../latex/chars';

const name = (e: Element) => e.localName.replace(/^\w+:/, '').toLowerCase();
const kids = (e: Element) => [...e.children];
const kid = (e: Element | undefined, n: string) => e && kids(e).find((c) => name(c) === n);
const val = (e: Element | undefined) =>
  e
    ? (e.getAttribute('m:val') ??
      e.getAttribute('val') ??
      e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/math', 'val'))
    : null;
const FUNC = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'sinh',
  'cosh',
  'tanh',
  'arcsin',
  'arccos',
  'arctan',
  'log',
  'ln',
  'exp',
  'lim',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'arg',
  'gcd',
  'deg',
  'dim',
  'ker',
]);
const esc = (t: string) => t.replace(/[%$#&_{}]/g, '\\$&').replace(/\\?~/g, '\\sim ');
const chars = (t: string) => mathToTex(esc(t.normalize('NFKC'))).trim();
const BIG: Record<string, string> = {
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  '∬': '\\iint',
  '∭': '\\iiint',
  '∮': '\\oint',
  '⋃': '\\bigcup',
  '⋂': '\\bigcap',
  '∐': '\\coprod',
};
const ACC: Record<string, string> = {
  '\u0302': '\\hat',
  '\u0303': '\\tilde',
  '\u0304': '\\bar',
  '\u0305': '\\overline',
  '\u0307': '\\dot',
  '\u0308': '\\ddot',
  '\u20d7': '\\vec',
  '\u030c': '\\check',
  '\u0306': '\\breve',
  '^': '\\hat',
  '~': '\\tilde',
  '˜': '\\tilde',
  '¯': '\\bar',
  '‾': '\\overline',
  '―': '\\overline',
  _: '\\overline',
  '˙': '\\dot',
  '¨': '\\ddot',
  '→': '\\vec',
  '⏞': '\\overbrace',
};
const br = (s: string) => `{${s.trim()}}`;
const DEL: Record<string, string> = {
  '{': '\\{',
  '}': '\\}',
  '|': '|',
  '‖': '\\|',
  '⟨': '\\langle',
  '⟩': '\\rangle',
  '⌈': '\\lceil',
  '⌉': '\\rceil',
  '⌊': '\\lfloor',
  '⌋': '\\rfloor',
  '': '.',
};
const join = (a: string[]) =>
  a.reduce((o, s) => o + (/\\[a-zA-Z]+$/.test(o) && /^[a-zA-Z]/.test(s) ? ' ' : '') + s, '');

export function ommlToLatex(e: Element): string {
  const all = (x: Element | undefined): string => (x ? join(kids(x).map(ommlToLatex)) : '');
  const n = name(e),
    pr = kid(e, n + 'pr');
  const E = () => all(kid(e, 'e'));
  switch (n) {
    case 'r': {
      const t = (
        kids(e)
          .filter((c) => name(c) === 't')
          .map((c) => c.textContent)
          .join('') ||
        (kid(e, 't')
          ? ''
          : [...e.childNodes]
              .filter((c) => !(c instanceof Element) || !/pr$/.test(name(c)))
              .map((c) => c.textContent)
              .join(''))
      ).replace(/\s*\n\s*/g, ' ');
      const rp = kid(e, 'rpr');
      if (!t.trim()) return t ? ' ' : '';
      if (rp && kid(rp, 'nor')) return `\\text{${t.replace(/[%$#&_{}]/g, '\\$&')}}`;
      const sty = val(kid(rp, 'sty')),
        scr = val(kid(rp, 'scr')),
        s = chars(t);
      if (scr === 'script') return `\\mathcal{${s}}`;
      if (scr === 'double-struck') return `\\mathbb{${s}}`;
      if (sty === 'b') return `\\mathbf{${s}}`;
      if (sty === 'bi') return `\\bm{${s}}`;
      if (sty === 'p' && /^[a-zA-Z]+$/.test(s)) return FUNC.has(s) ? `\\${s}` : `\\mathrm{${s}}`;
      return s;
    }
    case 'f': {
      const lin = val(kid(pr, 'type'));
      const a = all(kid(e, 'num')),
        b = all(kid(e, 'den'));
      return lin === 'lin' || lin === 'skw'
        ? `${a}/${b}`
        : lin === 'noBar'
          ? `\\binom${br(a)}${br(b)}`
          : `\\frac${br(a)}${br(b)}`;
    }
    case 'rad': {
      const d = all(kid(e, 'deg'));
      return `\\sqrt${d.trim() ? `[${d}]` : ''}${br(E())}`;
    }
    case 'ssup':
      return `${wrap(E())}^${br(all(kid(e, 'sup')))}`;
    case 'ssub':
      return `${wrap(E())}_${br(all(kid(e, 'sub')))}`;
    case 'ssubsup':
      return `${wrap(E())}_${br(all(kid(e, 'sub')))}^${br(all(kid(e, 'sup')))}`;
    case 'spre':
      return `{}_${br(all(kid(e, 'sub')))}^${br(all(kid(e, 'sup')))}${E()}`;
    case 'nary': {
      const c = val(kid(pr, 'chr')) ?? '∫';
      const a = all(kid(e, 'sub')),
        b = all(kid(e, 'sup'));
      return `${BIG[c] ?? chars(c)}${a.trim() ? `_${br(a)}` : ''}${b.trim() ? `^${br(b)}` : ''} ${E()}`;
    }
    case 'd': {
      const o = val(kid(pr, 'begchr')) ?? '(',
        c = val(kid(pr, 'endchr')) ?? ')',
        s = val(kid(pr, 'sepchr')) ?? '|';
      const es = kids(e)
        .filter((x) => name(x) === 'e')
        .map((x) => all(x));
      if (o === '{' && !c && /^\\begin\{(aligned|matrix)\}/.test(es[0] ?? ''))
        return es[0].replace(/\{(aligned|matrix)\}/g, '{cases}');
      if (/^\\begin\{matrix\}[\s\S]*\\end\{matrix\}$/.test(es[0] ?? '') && es.length === 1) {
        const k = ({ '[]': 'bmatrix', '()': 'pmatrix', '||': 'vmatrix' } as Record<string, string>)[o + c];
        if (k) return es[0].replace(/^\\begin\{matrix\}/, `\\begin{${k}}`).replace(/\\end\{matrix\}$/, `\\end{${k}}`);
      }
      return `\\left${DEL[o] ?? o}${es.join(` \\middle${DEL[s] ?? s} `)}\\right${DEL[c] ?? c}`;
    }
    case 'm':
      return `\\begin{matrix}${kids(e)
        .filter((x) => name(x) === 'mr')
        .map((r) =>
          kids(r)
            .filter((x) => name(x) === 'e')
            .map(all)
            .join(' & '),
        )
        .join(' \\\\ ')}\\end{matrix}`;
    case 'eqarr':
      return `\\begin{aligned}${kids(e)
        .filter((x) => name(x) === 'e')
        .map((x) => all(x).replace(/\\&/g, '&'))
        .join(' \\\\ ')}\\end{aligned}`;
    case 'func':
      return `${all(kid(e, 'fname'))} ${E()}`;
    case 'acc':
      return `${ACC[val(kid(pr, 'chr')) ?? '\u0302'] ?? '\\hat'}${br(E())}`;
    case 'bar':
      return `${val(kid(pr, 'pos')) === 'top' ? '\\overline' : '\\underline'}${br(E())}`;
    case 'groupchr':
      return `${val(kid(pr, 'pos')) === 'top' ? '\\overbrace' : '\\underbrace'}${br(E())}`;
    case 'limlow':
      return `${E()}_${br(all(kid(e, 'lim')))}`;
    case 'limupp':
      return `${E()}^${br(all(kid(e, 'lim')))}`;
    case 'borderbox':
      return `\\boxed${br(E())}`;
  }
  return /pr$/.test(n) ? '' : n === 't' ? chars(e.textContent ?? '') : all(e);
}
const wrap = (s: string) =>
  /^(\\?[a-zA-Z0-9]|\\[a-zA-Z]+(\{[^{}]*\})?|)$/.test(s.trim()) || /^\\left/.test(s)
    ? s.trim() || '{}'
    : `{${s.trim()}}`;

export function mathmlToLatex(e: Element): string {
  const tex = e.querySelector('annotation[encoding="application/x-tex"]');
  if (tex?.textContent?.trim()) return tex.textContent.trim();
  const k = kids(e).filter((c) => !/^annotation/.test(name(c)));
  const go = mathmlToLatex,
    row = (l: Element[]) => join(l.map(go));
  const t = (e.textContent ?? '').trim();
  const a = (i: number) => (k[i] ? go(k[i]) : '');
  switch (name(e)) {
    case 'mi':
      return t.length > 1
        ? FUNC.has(t)
          ? `\\${t}`
          : `\\mathrm{${chars(t)}}`
        : /bold/.test(e.getAttribute('mathvariant') ?? '')
          ? `\\mathbf{${chars(t)}}`
          : e.getAttribute('mathvariant') === 'normal'
            ? `\\mathrm{${chars(t)}}`
            : chars(t);
    case 'mn':
      return chars(t);
    case 'mo':
      return (
        BIG[t] ??
        (t === '{' || t === '}' ? `\\${t}` : FUNC.has(t) ? `\\${t}` : /^[\u2061-\u2064]$/.test(t) ? '' : chars(t))
      );
    case 'mtext':
      return `\\text{${(e.textContent ?? '').replace(/[%$#&_{}]/g, '\\$&')}}`;
    case 'mspace':
      return ' ';
    case 'mfrac':
      return `\\frac${br(a(0))}${br(a(1))}`;
    case 'msqrt':
      return `\\sqrt${br(row(k))}`;
    case 'mroot':
      return `\\sqrt[${a(1)}]${br(a(0))}`;
    case 'msup':
      return `${wrap(a(0))}^${br(a(1))}`;
    case 'msub':
    case 'munder':
      return `${name(e) === 'munder' ? a(0) : wrap(a(0))}_${br(a(1))}`;
    case 'msubsup':
    case 'munderover':
      return `${name(e) === 'munderover' ? a(0) : wrap(a(0))}_${br(a(1))}^${br(a(2))}`;
    case 'mover': {
      const o = (k[1]?.textContent ?? '').trim();
      return ACC[o] ? `${ACC[o]}${br(a(0))}` : `${a(0)}^${br(a(1))}`;
    }
    case 'mfenced': {
      const o = e.getAttribute('open') ?? '(',
        c = e.getAttribute('close') ?? ')';
      return `\\left${DEL[o] ?? o}${k.map(go).join(', ')}\\right${DEL[c] ?? c}`;
    }
    case 'mtable':
      return `\\begin{matrix}${k
        .map((r) =>
          kids(r)
            .map((c) => row(kids(c)))
            .join(' & '),
        )
        .join(' \\\\ ')}\\end{matrix}`;
    case 'mphantom':
      return '';
  }
  return k.length ? row(k) : chars(t);
}
