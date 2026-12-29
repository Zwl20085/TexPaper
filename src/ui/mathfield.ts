import type { MathField } from './dialogs';

/** Letter shortcuts that get in the way of names such as V_in, V_th, I_CC and t_sec. */
const OFF =
  '!in in th sh ch lb lg tg ctg cth cotg sec ii jj ee oo AA EE !EE NN ZZ QQ RR CC xin sint del grad arg mod && $ ∑'.split(
    ' ',
  );
const BIG =
  /\\(sum|prod|int|iint|oint|lim|max|min|bigcup|bigcap|limsup|liminf|coprod)\s*(\^(\{[^{}]*\}|.))?_\{?[^{}]*\}?$/;

/** Makes typing behave as in Word: an operator after a subscript goes back to the line. */
export function wireMathfield(mf: MathField) {
  const s = { ...mf.inlineShortcuts };
  for (const k of OFF) delete s[k];
  Object.assign(s, {
    sum: '\\sum',
    int: '\\int',
    prod: '\\prod',
    log: '\\log',
    lim: '\\lim',
    xx: { after: 'digit+closefence+space', value: '\\times' },
    '∆': '\\Delta',
    '∂': '\\partial',
    Ω: '\\Omega',
    '∑': '\\sum',
  });
  mf.inlineShortcuts = s;
  // A command typed as \alpha is finished when the focus goes to a button.
  mf.closest('dialog')?.addEventListener(
    'pointerdown',
    (e) => {
      if (!mf.contains(e.target as Node) && document.activeElement === mf)
        mf.executeCommand(['complete', 'accept-all']);
    },
    true,
  );
  mf.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === '|') {
        e.preventDefault();
        e.stopPropagation();
        mf.insert('\\vert ', { focus: true });
        return;
      }
      if (!/^[=<>+\-/^_]$/.test(e.key)) return;
      const p = mf.position;
      if ((mf as unknown as { mode: string }).mode !== 'math') return;
      const before = mf.getValue([[0, p]] as never) as string;
      const m = /([_^])(?:\{((?:[^{}]|\{[^{}]*\})*)\}|(\\[a-zA-Z]+|[^\\{}]))$/.exec(before);
      if (!m) return;
      const body = (m[2] ?? m[3]).replace(/[{}\s]/g, ''),
        sub = m[1] === '_';
      const out =
        e.key === '^'
          ? sub
          : e.key === '_'
            ? !sub
            : e.key === '/'
              ? sub
              : /[=<>]/.test(e.key)
                ? !BIG.test(before)
                : sub && !BIG.test(before) && /^(\d+|\\?[a-zA-Z]{2,})$/.test(body);
      if (!out || !body) return;
      // Leaves the script only when the cursor is really inside one.
      const n = mf.position;
      mf.executeCommand('moveAfterParent');
      if (mf.position === n) return;
      const after = mf.getValue([[0, mf.position]] as never) as string;
      if (after !== before && !after.startsWith(before)) mf.position = n;
    },
    true,
  );
}

/** Tidies what the visual field wrote: empty boxes go, and word subscripts stand upright as IEEE asks. */
export function polishTyped(s: string, old: string): string {
  s = s
    .replace(/\\([dt]?frac)(?![a-zA-Z]|\s*[{\d\\a-z])/g, '\\$1{}{}')
    .replace(/\\sqrt(?![a-zA-Z]|\s*[[{\d\\])/g, '\\sqrt{}');
  s = s
    .replace(/\\placeholder\{([^{}]*)\}/g, '$1')
    .replace(/_\{\}/g, '')
    .replace(/\^\{\}/g, '')
    .replace(/\\differentialD\s*/g, 'd')
    .replace(/\\exponentialE/g, 'e')
    .replace(/\\imaginaryI/g, 'i')
    .replace(/\\imaginaryJ/g, 'j')
    .replace(/\\vert(?=[^a-zA-Z]|$)\s*/g, '|')
    .replace(/\\vert\s+/g, '|');
  return s.replace(/_\{([A-Za-z,\\ ]{2,})\}/g, (all, b: string) => {
    if (old.includes(all) || /\\(?!(max|min|int|sum|pi|sup|inf|lim|sec|ln|log|deg|det|arg)(?![a-zA-Z]))/.test(b))
      return all;
    return `_{${b
      .replace(/\\/g, '')
      .split(',')
      .map((w) => {
        const t = w.trim();
        return /^[A-Za-z]{2,}$/.test(t) &&
          (!/^[i-n]{2,3}$/.test(t) || /^(in|min|lim|mm|nl)$/.test(t)) &&
          !/^(xy|yx|xx|yy|xz|yz|zz)$/.test(t)
          ? `\\mathrm{${t}}`
          : t;
      })
      .join(',')}}`;
  });
}
