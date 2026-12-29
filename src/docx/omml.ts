import katex from 'katex';
import { cleanMath, wrapAlign } from '../latex/mathsrc';

const X = (s: string) =>
  s
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const NARY = '∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀⨄⨆';
const STOP = /^[=<>≤≥≠≈≡∼≃≅≪≫∈∝→←⇒⇔+−\-±∓,;≜≔:]$/;
const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
const CTRL = `<m:ctrlPr>${FONT}</m:ctrlPr>`;

interface Style {
  sty?: string;
  scr?: string;
  nor?: boolean;
}
const VARIANT: Record<string, Style> = {
  normal: { sty: 'p' },
  bold: { sty: 'b' },
  italic: { sty: 'i' },
  'bold-italic': { sty: 'bi' },
  script: { sty: 'p', scr: 'script' },
  'bold-script': { sty: 'b', scr: 'script' },
  'double-struck': { sty: 'p', scr: 'double-struck' },
  fraktur: { sty: 'p', scr: 'fraktur' },
  'bold-fraktur': { sty: 'b', scr: 'fraktur' },
  'sans-serif': { sty: 'p', scr: 'sans-serif' },
  'bold-sans-serif': { sty: 'b', scr: 'sans-serif' },
  'sans-serif-italic': { sty: 'i', scr: 'sans-serif' },
  monospace: { sty: 'p', scr: 'monospace' },
};
const run = (t: string, s: Style) =>
  t
    ? `<m:r><m:rPr>${s.nor ? '<m:nor/>' : `${s.scr ? `<m:scr m:val="${s.scr}"/>` : ''}<m:sty m:val="${s.sty ?? 'i'}"/>`}</m:rPr>${FONT}<m:t xml:space="preserve">${X(t)}</m:t></m:r>`
    : '';

const kids = (e: Element) => [...e.children].filter((c) => c.localName !== 'annotation');
const text = (e: Element | undefined) =>
  (e?.textContent ?? '').replace(/^\u2223$/, '|').replace(/[\u2061-\u2064\u200b]/g, '');
/** Unwraps single-child mrow/mstyle so operators are recognised. */
function core(e: Element | undefined): Element | undefined {
  while (e && ['mrow', 'mstyle', 'mpadded', 'semantics'].includes(e.localName) && kids(e).length === 1) e = kids(e)[0];
  return e;
}
const E = (tag: string, inner: string) => `<m:${tag}>${inner}</m:${tag}>`;
const isNary = (e?: Element) => {
  const c = core(e);
  return !!c && c.localName === 'mo' && text(c).length === 1 && NARY.includes(text(c));
};

function seq(list: Element[]): string {
  let out = '';
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const base = ['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'].includes(e.localName) ? kids(e)[0] : e;
    if (isNary(base)) {
      // The operand runs up to the next relation or sum, as Word's own editor does.
      let j = i + 1;
      while (j < list.length && !(core(list[j])?.localName === 'mo' && STOP.test(text(core(list[j]))) && j > i + 1))
        j++;
      const k = kids(e),
        t = e.localName;
      const lim = t.startsWith('munder') || t === 'mover' ? 'undOvr' : 'subSup';
      const sub = e === base ? '' : /^(msub|munder)/.test(t) ? conv(k[1]) : '';
      const sup = e === base ? '' : t === 'msup' || t === 'mover' ? conv(k[1]) : k[2] ? conv(k[2]) : '';
      out += E(
        'nary',
        `<m:naryPr><m:chr m:val="${text(core(base))}"/><m:limLoc m:val="${lim}"/>${sub ? '' : '<m:subHide m:val="1"/>'}${sup ? '' : '<m:supHide m:val="1"/>'}${CTRL}</m:naryPr>` +
          E('sub', sub) +
          E('sup', sup) +
          E('e', seq(list.slice(i + 1, j))),
      );
      i = j - 1;
      continue;
    }
    // Named functions: "sin x", "max_i w_i", "lim …".
    const fn = core(['munder', 'msub', 'msup', 'msubsup'].includes(e.localName) ? kids(e)[0] : e);
    if (
      fn &&
      /^m[io]$/.test(fn.localName) &&
      text(fn).length > 1 &&
      /^[a-z ]+$/i.test(text(fn)) &&
      fn.getAttribute('mathvariant') !== 'italic'
    ) {
      let s = i + 1;
      while (s < list.length && core(list[s])?.localName === 'mo' && !text(list[s])) s++;
      while (s < list.length && list[s].localName === 'mspace') s++;
      if (s < list.length && !(core(list[s])?.localName === 'mo' && STOP.test(text(core(list[s]))))) {
        let j = s + 1;
        if (
          e.localName === 'munder' ||
          isNary(
            ['msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover'].includes(list[s].localName)
              ? kids(list[s])[0]
              : list[s],
          )
        )
          while (j < list.length && !(core(list[j])?.localName === 'mo' && STOP.test(text(core(list[j]))))) j++;
        out += E('func', `<m:funcPr>${CTRL}</m:funcPr>` + E('fName', conv(e)) + E('e', seq(list.slice(s, j))));
        i = j - 1;
        continue;
      }
    }
    out += conv(e);
  }
  return out;
}
function fenced(list: Element[]): string | null {
  const a = core(list[0]),
    z = core(list.at(-1));
  const f = (e?: Element) => e?.localName === 'mo' && e.getAttribute('fence') === 'true' && !e.hasAttribute('minsize');
  // KaTeX leaves out the empty side of \\left. and of cases.
  const L = f(a),
    R = f(z) && list.length > 1;
  if (list.length < 2 || (!L && !R)) return null;
  const parts: Element[][] = [[]];
  let sep = '';
  for (const e of list.slice(L ? 1 : 0, R ? -1 : undefined))
    if (f(core(e)) && core(e)!.getAttribute('lspace') === '0.05em' && '|∣/'.includes(text(e))) {
      sep = text(e);
      parts.push([]);
    } else parts.at(-1)!.push(e);
  const pair = (l: string, r: string, inner: string) =>
    E('d', `<m:dPr><m:begChr m:val="${X(l)}"/><m:endChr m:val="${X(r)}"/>${CTRL}</m:dPr>${E('e', inner)}`);
  // Word shrinks a pair with a separator, sum and all. A bar in a pair of its own, open on the right, grows as it should.
  const [head, ...tail] = parts;
  return pair(
    L ? text(a) : '',
    R ? text(z) : '',
    seq(head) + tail.reduceRight((inner, p) => pair(sep, '', seq(p) + inner), ''),
  );
}
const ACC: Record<string, string> = {
  '^': '\u0302',
  '\u02c6': '\u0302',
  '~': '\u0303',
  '\u02dc': '\u0303',
  '\u02d9': '\u0307',
  '\u00a8': '\u0308',
  '\u20d7': '\u20d7',
  '→': '\u20d7',
  '\u02c7': '\u030c',
  '\u02d8': '\u0306',
  '`': '\u0300',
  '\u02ca': '\u0301',
  '\u02cb': '\u0300',
  '\u00b4': '\u0301',
  '\u02da': '\u030a',
  '\u20db': '\u20db',
  '...': '\u20db',
};
const BAR = new Set(['ˉ', '¯', '‾', '―', '_', '\u2015', '\u0332', '\u0305']);

function conv(e: Element | undefined): string {
  if (!e) return '';
  const k = kids(e);
  const one = (i: number) => E('e', conv(k[i]) || run('\u200b', { sty: 'p' })); // Word draws a box for an empty base
  switch (e.localName) {
    case 'mi':
    case 'mn':
    case 'mo': {
      const t = text(e);
      const v = e.getAttribute('mathvariant');
      const s = v
        ? (VARIANT[v] ?? {})
        : { sty: e.localName === 'mi' && [...t].length === 1 && !/[\u0391-\u03a9∞∂∇]/.test(t) ? 'i' : 'p' };
      return run(t, s);
    }
    case 'mtext': {
      const v = VARIANT[e.getAttribute('mathvariant') ?? ''];
      const t = e.textContent ?? '';
      return t.trim() === ''
        ? run(t ? '\u2009' : '', { sty: 'p' })
        : run(t.replace(/\u00a0/g, ' '), v?.sty === 'b' ? v : { nor: true });
    }
    case 'ms':
      return run(text(e), { nor: true });
    case 'mspace': {
      const w = parseFloat(e.getAttribute('width') ?? '0');
      return w >= 1 ? run('\u2003', { sty: 'p' }) : w > 0.2 ? run('\u2005', { sty: 'p' }) : '';
    }
    case 'mfrac': {
      const th = e.getAttribute('linethickness');
      const noBar = th !== null && parseFloat(th) === 0;
      return E(
        'f',
        `<m:fPr>${noBar ? '<m:type m:val="noBar"/>' : ''}${CTRL}</m:fPr>` + E('num', conv(k[0])) + E('den', conv(k[1])),
      );
    }
    case 'msqrt':
      return E('rad', `<m:radPr><m:degHide m:val="1"/>${CTRL}</m:radPr><m:deg/>` + E('e', seq(k)));
    case 'mroot':
      return E('rad', `<m:radPr>${CTRL}</m:radPr>` + E('deg', conv(k[1])) + one(0));
    case 'msub':
      return E('sSub', `<m:sSubPr>${CTRL}</m:sSubPr>` + one(0) + E('sub', conv(k[1])));
    case 'msup':
      if (!text(k[0]) && /^[∘◦]$/.test(text(k[1]))) return run('°', { sty: 'p' });
      return E('sSup', `<m:sSupPr>${CTRL}</m:sSupPr>` + one(0) + E('sup', conv(k[1])));
    case 'msubsup':
      return E('sSubSup', `<m:sSubSupPr>${CTRL}</m:sSubSupPr>` + one(0) + E('sub', conv(k[1])) + E('sup', conv(k[2])));
    case 'mover':
    case 'munder': {
      const top = e.localName === 'mover',
        c = text(k[1]).trim();
      if (BAR.has(c)) return E('bar', `<m:barPr><m:pos m:val="${top ? 'top' : 'bot'}"/>${CTRL}</m:barPr>` + one(0));
      if (top && ACC[c] && core(k[1])?.localName === 'mo')
        return E('acc', `<m:accPr><m:chr m:val="${ACC[c]}"/>${CTRL}</m:accPr>` + one(0));
      if ('⏞⏟⎴⎵'.includes(c) && c)
        return E(
          'groupChr',
          `<m:groupChrPr><m:chr m:val="${c}"/><m:pos m:val="${top ? 'top' : 'bot'}"/>${top ? '<m:vertJc m:val="bot"/>' : ''}${CTRL}</m:groupChrPr>` +
            one(0),
        );
      return E(
        top ? 'limUpp' : 'limLow',
        `<m:lim${top ? 'Upp' : 'Low'}Pr>${CTRL}</m:lim${top ? 'Upp' : 'Low'}Pr>` + one(0) + E('lim', conv(k[1])),
      );
    }
    case 'munderover':
      return E(
        'limUpp',
        `<m:limUppPr>${CTRL}</m:limUppPr>` +
          E('e', E('limLow', `<m:limLowPr>${CTRL}</m:limLowPr>` + one(0) + E('lim', conv(k[1])))) +
          E('lim', conv(k[2])),
      );
    case 'mtable': {
      const rows = k.map((r) => kids(r));
      const n = Math.max(1, ...rows.map((r) => r.length));
      const al = (e.getAttribute('columnalign') ?? '').split(/\s+/);
      const tight = parseFloat(e.getAttribute('columnspacing') ?? '1') < 0.5;
      const cols = Array.from(
        { length: n },
        (_, i) =>
          `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${al[i] || al.at(-1) || 'center'}"/></m:mcPr></m:mc>`,
      ).join('');
      return E(
        'm',
        `<m:mPr><m:plcHide m:val="1"/>${tight ? '<m:cGpRule m:val="3"/><m:cGp m:val="0"/>' : ''}<m:mcs>${cols}</m:mcs>${CTRL}</m:mPr>` +
          rows
            .map((r) => E('mr', Array.from({ length: n }, (_, i) => E('e', r[i] ? cell(r[i]) : '')).join('')))
            .join(''),
      );
    }
    case 'mphantom':
      return '';
    case 'menclose':
      if (/strike/.test(e.getAttribute('notation') ?? '')) {
        const nt = e.getAttribute('notation')!;
        return E(
          'borderBox',
          `<m:borderBoxPr>${['Top', 'Bot', 'Left', 'Right'].map((x) => `<m:hide${x} m:val="1"/>`).join('')}${/updiagonal/.test(nt) ? '<m:strikeBLTR m:val="1"/>' : ''}${/downdiagonal/.test(nt) ? '<m:strikeTLBR m:val="1"/>' : ''}${CTRL}</m:borderBoxPr>` +
            E('e', seq(k)),
        );
      }
      return E('borderBox', `<m:borderBoxPr>${CTRL}</m:borderBoxPr>` + E('e', seq(k)));
    default:
      return fenced(k) ?? seq(k);
  }
}

/** A cell that starts with a relation gets an empty left side, or Word sets no space before it. */
function cell(e: Element): string {
  let l = core(e.children[0]),
    all = l && ['mrow', 'mstyle'].includes(l.localName) ? kids(l) : [...e.children];
  all = all.filter((x) => x.localName !== 'mrow' || kids(x).length);
  l = core(all[0]);
  return (!text(e) || (l?.localName === 'mo' && STOP.test(text(l))) ? run('\u200b', { sty: 'p' }) : '') + seq(kids(e));
}

/** LaTeX → native Word equation. Throws when the LaTeX itself is invalid. */
export function latexToOmml(latex: string, display: boolean, macros: Record<string, string> = {}): string {
  const s = wrapAlign(cleanMath(latex));
  const html = katex.renderToString(s, {
    output: 'mathml',
    displayMode: display,
    throwOnError: true,
    strict: 'ignore',
    macros: { ...macros },
  });
  const xml = /<math[\s\S]*<\/math>/.exec(html)![0].replace(/&nbsp;/g, '\u00a0');
  const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement;
  if (root.localName !== 'math') throw new Error('MathML parse error');
  return `<m:oMath>${conv(kids(root)[0])}</m:oMath>`;
}

/** The same equation as Word itself writes it into the HTML of the clipboard: letters stand right in the run, and the slant comes from the HTML around it. */
export function clipboardOmml(latex: string, display: boolean, macros: Record<string, string> = {}): string {
  let x: string;
  try {
    x = latexToOmml(latex, display, macros);
  } catch {
    return '';
  }
  x = x
    .replace(/<m:ctrlPr>[\s\S]*?<\/m:ctrlPr>/g, '')
    .replace(
      /<m:r><m:rPr>([\s\S]*?)<\/m:rPr>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<m:t[^>]*>([\s\S]*?)<\/m:t><\/m:r>/g,
      (_m, pr: string, t: string) => {
        const sty = /<m:sty m:val="(\w+)"/.exec(pr)?.[1] ?? 'p',
          plain = pr === '<m:sty m:val="i"/>',
          run = `<span style='font-family:"Cambria Math",serif'><m:r>${plain ? '' : `<m:rPr>${pr}</m:rPr>`}${t}</m:r></span>`,
          i = /i/.test(sty) ? `<i>${run}</i>` : run;
        return /b/.test(sty) ? `<b>${i}</b>` : i;
      },
    );
  return (display ? `<m:oMathPara>${x}</m:oMathPara>` : x).replace(/--/g, '-&#45;');
}
