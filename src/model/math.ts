import katex from 'katex';
import { cleanMath, wrapAlign } from '../latex/mathsrc';

const cache = new Map<string, string>();
let macros: Record<string, string> = {},
  macroKey = '';
export function setMacros(m: Record<string, string>): boolean {
  const k = JSON.stringify(m);
  if (k === macroKey) return false;
  macroKey = k;
  macros = m;
  cache.clear();
  return true;
}

/** KaTeX markup, cached: retyping a paragraph never re-renders its equations. */
export function renderMath(latex: string, display: boolean): string {
  const key = (display ? 'D' : 'I') + latex;
  let h = cache.get(key);
  if (h === undefined) {
    const src = wrapAlign(cleanMath(latex));
    h = katex.renderToString(src, {
      displayMode: display,
      throwOnError: false,
      output: 'html',
      strict: 'ignore',
      macros: { ...macros },
    });
    if (cache.size > 4000) cache.clear();
    cache.set(key, h);
  }
  return h;
}
export const macrosNow = () => macros;
/** MathML for other programs, without the LaTeX that KaTeX adds for its own readers. */
export function mathml(latex: string, display: boolean): string {
  const html = katex.renderToString(wrapAlign(cleanMath(latex)), {
    displayMode: display,
    throwOnError: false,
    output: 'mathml',
    strict: 'ignore',
    macros: { ...macros },
  });
  const m = new DOMParser().parseFromString(html, 'text/html').querySelector('math');
  if (!m) return '';
  m.querySelectorAll('annotation').forEach((e) => e.remove());
  const sem = m.querySelector('semantics');
  if (sem) sem.replaceWith(...sem.childNodes);
  return m.outerHTML;
}
