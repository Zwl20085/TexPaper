/** Cleans equation source once, so the editor, the PDF and Word all see the same thing. */
const ENV =
  /^\\begin\{(equation|align|gather|displaymath|math|eqnarray|IEEEeqnarray|multline|flalign|alignat|split|aligned)(\*?)\}([\s\S]*)\\end\{\1\2\}$/;

export const needsAlign = (s: string) =>
  /\\\\|(^|[^\\])&/.test(s.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}/g, ''));

export function cleanMath(src: string): string {
  let s = src.replace(/\r\n?/g, '\n').trim();
  // "98.5%" is a percent sign; any other bare % starts a LaTeX comment.
  s = s.replace(/(^|[^\\])((?:\\\\)*)%([^\n]*)(\n?)/g, (_m, a: string, b: string, rest: string, nl: string) =>
    /\d/.test(a) ? `${a}${b}\\%${rest}${nl}` : a + b + nl,
  );
  for (let k = 0; k < 4; k++) {
    const w =
      /^\$\$([\s\S]*)\$\$$/.exec(s) ??
      /^\\\[([\s\S]*)\\\]$/.exec(s) ??
      /^\\\(([\s\S]*)\\\)$/.exec(s) ??
      /^\$([^$]*)\$$/.exec(s);
    if (w) {
      s = w[1].trim();
      continue;
    }
    const e = ENV.exec(s);
    if (!e || s.indexOf(`\\end{${e[1]}${e[2]}}`) !== s.lastIndexOf(`\\end{${e[1]}${e[2]}}`)) break;
    s = e[3].trim();
    if (/eqnarray/.test(e[1])) s = s.replace(/^\{[^{}]*\}/, '').replace(/&\s*([^&\\]{1,3}|\\[a-z]+)\s*&/g, '&$1 ');
    if (e[1] === 'alignat') s = s.replace(/^\{\d+\}/, '');
    if (e[1] === 'aligned') s = s.replace(/^\[\w\]/, '');
  }
  s = s
    .replace(/\\(?:label|tag\*?)\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:nonumber|notag|displaystyle(?=\s*$))(?![a-zA-Z])/g, '')
    .replace(/\\degree(?![a-zA-Z])/g, '{}^{\\circ}')
    .replace(/\\differentialD(?![a-zA-Z])/g, '\\mathrm{d}')
    .replace(/\\exponentialE(?![a-zA-Z])/g, '\\mathrm{e}')
    .replace(/\\imaginaryI(?![a-zA-Z])/g, '\\mathrm{i}')
    .replace(/\n[ \t]*(?:\n[ \t]*)+/g, '\n')
    .replace(/\\\\\s*$/, '');
  return balance(s.trim());
}
/** A missing brace would otherwise swallow the rest of the paper. */
function balance(s: string): string {
  let d = 0,
    out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      out += s[i] + (s[++i] ?? ' ');
      continue;
    }
    if (s[i] === '{') d++;
    else if (s[i] === '}') {
      if (!d) continue;
      d--;
    } else if (s[i] === '$' && !d) continue;
    out += s[i];
  }
  return out + '}'.repeat(d);
}
/** Aligned lines need a wrapper, on their own line and inside a sentence. */
export const wrapAlign = (s: string) => (needsAlign(s) ? `\\begin{aligned}\n${s}\n\\end{aligned}` : s);
