import katex from 'katex';

const cache = new Map<string, string>();
let macros: Record<string, string> = {}, macroKey = '';
export function setMacros(m: Record<string, string>): boolean { const k = JSON.stringify(m); if (k === macroKey) return false; macroKey = k; macros = m; cache.clear(); return true; }

/** KaTeX markup, cached: retyping a paragraph never re-renders its equations. */
export function renderMath(latex: string, display: boolean): string {
  const key = (display ? 'D' : 'I') + latex; let h = cache.get(key);
  if (h === undefined) {
    const src = display && /\\\\|(^|[^\\])&/.test(latex.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}/g, '')) ? `\\begin{aligned}${latex}\\end{aligned}` : latex;
    h = katex.renderToString(src, { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore', macros: { ...macros } });
    if (cache.size > 4000) cache.clear(); cache.set(key, h);
  }
  return h;
}
