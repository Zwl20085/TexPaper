/** AutoCorrect: slips that are put right while typing. `fix` looks at the text alone; the plugin finds the text and makes the change as a step of its own, so Ctrl+Z takes back the correction and keeps what was typed. */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { TYPOS } from '../data/words';

/** What the place allows: whole sentences, the short texts of a table, or only the words. */
export type Where = 'prose' | 'cell' | 'words';
export interface Place {
  where: Where;
  /** The first word of this block begins a sentence. */ opens: boolean;
  /** Chinese punctuation belongs here. */ han: boolean;
}
export interface Fix {
  from: number;
  to: number;
  text: string;
}

const set = (s: string) => new Set(s.split(' '));
/** A full stop after these does not end a sentence. */
const ABBR = set(
  'al eg ie etc vs cf viz fig figs eq eqs eqn eqns ref refs sec secs sect tab no nos vol pp ch chap app appl art def thm prop approx resp dr mr mrs ms prof st jr sr inc ltd co corp dept univ ed eds rev min max avg std temp est ca trans proc conf int lett mag electron eng ind jan feb mar apr jun jul aug sep sept oct nov dec',
);
const SHORT = set('as at an am be by do go he if in is it me my no of on or so to up us we');
/** Functions, signals and names that keep their small letters at the start of a sentence, or need more than one capital. */
const KEEP = set(
  'abc abs arg avg cos sin tan cot sec exp log max min mod sgn sup inf lim det diag var cov emi emf esr esl igbt igbts mosfet mosfets fpga adc dac dab sic gan gto led leds ups usb iec iso arxiv alpha beta gamma delta epsilon theta lambda sigma omega https http',
);
const PROPER: Record<string, string> = Object.fromEntries(
  'MATLAB Simulink LaTeX IEEE Fourier Laplace Kalman Lyapunov Nyquist Kirchhoff Thevenin English Chinese European American Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February April June July September October November December'
    .split(' ')
    .map((w) => [w.toLowerCase(), w]),
);
const NOT: Record<string, string> = Object.fromEntries(
  'aren couldn didn doesn don hadn hasn haven isn shouldn wasn weren wouldn'.split(' ').map((w) => [`${w}t`, `${w}’t`]),
);
const UNITS: Record<string, string> = Object.fromEntries(
  'Hz kHz MHz GHz kW kWh kV kVA kVAR dB kPa kbps'.split(' ').map((u) => [u.toLowerCase(), u]),
);
const WIDE: Record<string, string> = {
  '，': ',',
  '。': '.',
  '；': ';',
  '：': ':',
  '？': '?',
  '！': '!',
  '（': '(',
  '）': ')',
};
/** Two capitals by a slow Shift key. Only words that are sure: PCBs and ICs are right. */
const SLOW =
  /^(THis|THe|THat|THese|THose|THen|THere|THerefore|THus|WHen|WHere|WHile|WHich|WIth|FOr|ANd|FRom|HOwever|MOreover|FUrthermore|ADditionally|BEcause|SInce|ALso|ALthough|AFter|BOth|EAch)$/;
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

/** Whether a new sentence begins behind this text. */
export function begins(before: string, opens: boolean): boolean {
  const t = before.trimEnd();
  if (!t) return opens;
  if (t === before) return false;
  const last = /\S+$/.exec(t)![0].replace(/[)\]”’"']+$/, ''),
    end = /([.!?]+)$/.exec(last);
  if (!end || /\.\./.test(end[1])) return false;
  const w = last.slice(0, -end[1].length).replace(/^[([“‘"']+/, '');
  if (!w || /[([{=,]$/.test(w) || /^\p{L}$/u.test(w) || (w === '\ufffc' && end[1] !== '.')) return false;
  if (/^(in|ft|yd|mi|lbs?|oz|s|sec|min|h|hrs?)$/.test(w) && /\d\s*$/.test(t.slice(0, -/\S+$/.exec(t)![0].length)))
    return false;
  if (/^(\p{L}{1,2}\.)+\p{L}{1,2}$/u.test(w) || ABBR.has(w.toLowerCase())) return false;
  return !(/^(\d+|[IVX]+)$/.test(w) && t.length === last.length);
}
/** A word that may get a capital: none with capitals, numbers or signs in it, no variable, no unit. */
function plain(w: string): boolean {
  const m = /^([a-zß-öø-ÿ]+)([’'-][a-zß-öø-ÿ]+)*$/.exec(w);
  if (!m) return false;
  const a = m[1];
  return a.length < 2
    ? w === 'a'
    : a.length === 2
      ? SHORT.has(a) || /^(co|re|de)-/.test(w)
      : /[aeiouy]/.test(a) && !KEEP.has(a);
}
/** What a word was meant to be, whatever stands around it. */
function meant(w: string): string {
  const low = w.toLowerCase();
  if (Object.hasOwn(TYPOS, low) && !/[A-Z].*[A-Z]/.test(w)) return /^[A-Z]/.test(w) ? cap(TYPOS[low]) : TYPOS[low];
  if (Object.hasOwn(NOT, low) && !/[A-Z].*[A-Z]/.test(w)) return /^[A-Z]/.test(w) ? cap(NOT[low]) : NOT[low];
  return SLOW.test(w) ? w[0] + w.slice(1).toLowerCase() : w;
}

/** The one change to make in the text before the cursor, whose last letter was just typed. Enter counts as a line break. */
export function fix(t: string, at: Place): Fix | null {
  const n = t.length;
  let m: RegExpExecArray | null;
  if (at.where !== 'words') {
    if (!at.han && (m = /([A-Za-z0-9)\]%°’”\ufffc,.])( ?)([，。；：？！（）])$/.exec(t))) {
      const c = m[3],
        num = /\d/.test(m[1]) && /[，。：]/.test(c);
      return { from: n - 1 - m[2].length, to: n, text: c === '（' ? ' (' : WIDE[c] + (c === '）' || num ? '' : ' ') };
    }
    // A decimal such as .5, an ellipsis or := may follow the space, so only the comma and the semicolon go at once.
    if ((m = /[\p{L}\p{N})\]%°’”"\ufffc]([ \u00a0]+)[,;]$/u.exec(t)))
      return { from: n - 1 - m[1].length, to: n - 1, text: '' };
    if ((m = /(?:[\p{L}\p{N})\]%°’”\ufffc]([ \u00a0]+)[?!]|(?:\p{L}{3}|\))([ \u00a0]+):)\s$/u.exec(t))) {
      const k = (m[1] ?? m[2]).length;
      return { from: n - 2 - k, to: n - 2, text: '' };
    }
    // The full stop waits for the next word, because “. . .” keeps its spaces.
    if ((m = /[\p{L}\p{N})\]%°’”"\ufffc]([ \u00a0]+)\.(?: +[^\s.]|\s*\n)$/u.exec(t)))
      return { from: m.index + 1, to: m.index + 1 + m[1].length, text: '' };
    if (/[\p{L})\]\ufffc]([,;])\1$/u.test(t)) return { from: n - 1, to: n, text: '' };
    // Two spaces are a slip. More of them are meant, and reach the PDF.
    if ((m = /\S( {2})[^\s,;.:!?]$/.exec(t))) return { from: n - 1 - m[1].length, to: n - 1, text: ' ' };
    if ((m = /(?:^|\s)et\.? al(\.?)[\s,]$/.exec(t)) && !(m[1] && /et al/.test(m[0]))) {
      const k = m[0].trimStart().length;
      return { from: n - k, to: n - 1, text: 'et al.' };
    }
  }
  // Slips in spelling, as soon as the word is over.
  if ((m = /(?:^|[^\p{L}\p{N}\\’'\-_/@.])(\p{L}{3,})[\s.,;:)]$/u.exec(t)) && !/\s/.test(t[n - 1])) {
    const to = meant(m[1]);
    return to === m[1] ? null : { from: n - 1 - m[1].length, to: n - 1, text: to };
  }
  if (!(m = /(?:^|\s)([([“‘"']*)([^\s]+?)([.,;:!?)\]”’"']*)\s$/.exec(t))) return null;
  const w = m[2],
    to = n - 1 - m[3].length,
    from = to - w.length,
    before = t.slice(0, from - m[1].length),
    word = (text: string): Fix | null => (text === w ? null : { from, to, text });
  if (at.where === 'words') return /^\p{L}{3,}$/u.test(w) ? word(meant(w)) : null;
  if (!m[1] && /\d[ \u00a0]?$/.test(before) && Object.hasOwn(UNITS, w.toLowerCase()) && w !== 'mHz')
    return word(UNITS[w.toLowerCase()]);
  const glued = /^(\d+(?:\.\d+)?)([A-Za-z]{2,4})$/.exec(w);
  if (glued && Object.hasOwn(UNITS, glued[2].toLowerCase()) && glued[2] !== 'mHz')
    return word(glued[1] + UNITS[glued[2].toLowerCase()]);
  if (at.where === 'prose') {
    if (/^i[’'](m|ve|ll|d)$/.test(w)) return word(cap(w));
    // Alone in a sentence, i may be a current or an index. The verb behind it tells.
    if (
      /^(am|have|think|believe|want|hope|agree|suggest|propose|recommend|feel|know|did|do)$/.test(w) &&
      /(?:^|\s)i $/.test(before) &&
      !/(?:^|[\s,])\p{L},? (?:and|or) i $/u.test(before)
    )
      return { from: before.length - 2, to: before.length - 1, text: 'I' };
    // At the start of a sentence the next word tells: “i is”, “i and v” and “i flows” are about a symbol.
    if (
      /^\p{Ll}{2,}$/u.test(w) &&
      (!/s$/.test(w) || /^(always|thus|perhaps|sometimes)$/.test(w)) &&
      !/^(and|or|are|were|in|of|to|at|for|from|can|may|will|with|vs|than|goes|being|through|versus|equal|between|denote|represent|must|should|the|over|on|by|as)$/.test(
        w,
      ) &&
      /(?:^|\s)i $/.test(before) &&
      begins(before.slice(0, -2), at.opens)
    )
      return { from: before.length - 2, to: before.length - 1, text: 'I' };
    // “turned on on the edge” and “dealt with with care” are right, so only these.
    if (/^(the|an|of|and)$/.test(w) && new RegExp(`(?:^|\\s)${w} $`, 'i').test(before) && from === before.length)
      return { from: from - 1, to, text: '' };
    const stuck = /^(\p{L}{3,}[,;])(\p{L}{3,})$/u.exec(w),
      next = /^(\p{Ll}{3,}\.)(?:\p{Lu}\p{Ll}{2,}|A|I|In|It|We|As|At|If|To|On|By)$/u.exec(w),
      word1 = (x: string) => plain(x.toLowerCase()) && !ABBR.has(x.toLowerCase());
    if ((stuck && word1(stuck[1].slice(0, -1)) && word1(stuck[2])) || next) {
      const k = from + (stuck ?? next)![1].length;
      return { from: k, to: k, text: ' ' };
    }
  }
  let good = /^\p{L}{3,}$/u.test(w) ? meant(w) : w;
  if (good === w && Object.hasOwn(PROPER, w)) good = PROPER[w];
  if (at.where === 'prose' && begins(before, at.opens)) {
    if (!m[1] && w.length === 1 && t[to] === ')') return null;
    if (good === good.toLowerCase() && plain(good)) good = cap(good);
  }
  return word(good);
}

// ---------- in the editor ----------
const HAN = /\p{Script=Han}/gu;
/** Struck text is not there any more. */
const gone = (n: PMNode) => n.marks.some((m) => m.type.name === 'del');
/** The text before the cursor with the place of each letter. What is no text counts as one sign. */
function textBefore(s: EditorState, pos: number): { t: string; at: number[] } {
  const $p = s.doc.resolve(pos),
    start = $p.start();
  let t = '';
  const at: number[] = [];
  $p.parent.forEach((n, o) => {
    if (start + o >= pos || gone(n)) return;
    const x = n.isText ? n.text!.slice(0, pos - start - o) : '\ufffc';
    t += x;
    for (let i = 0; i < x.length; i++) at.push(start + o + i);
  });
  return { t, at };
}
function placeAt(s: EditorState, pos: number): Place | null {
  const $p = s.doc.resolve(pos),
    p = $p.parent,
    k = p.type.name;
  if (!p.isTextblock || k === 'bibitem' || p.type.spec.code) return null;
  const inside = (r: RegExp) => {
    for (let d = $p.depth; d > 0; d--) if (r.test($p.node(d).type.name)) return $p.index(d - 1) + 1;
    return 0;
  };
  const where: Where =
    inside(/^nomenclature$/) || /^(authors|keywords|bio_name)$/.test(k)
      ? 'words'
      : inside(/^table_(cell|header)$/)
        ? 'cell'
        : 'prose';
  return { where, opens: where === 'prose' && opening(s, pos), han: false };
}
/** "where" after an equation goes on with the sentence before it, and lists may have small letters: they follow the items already there. */
function opening(s: EditorState, pos: number): boolean {
  const $p = s.doc.resolve(pos);
  if ($p.parent.type.name !== 'paragraph') return true;
  const box = $p.node($p.depth - 1);
  if (box.type.name === 'list_item') {
    if ($p.index($p.depth - 1)) return true;
    const list = $p.node($p.depth - 2),
      i = $p.index($p.depth - 2);
    return i > 0 && /^\P{L}*\p{Lu}/u.test(list.child(i - 1).textContent);
  }
  for (let i = $p.index($p.depth - 1) - 1; i >= 0; i--) {
    const n = box.child(i),
      k = n.type.name;
    if (k === 'figure' || k === 'table_block') continue;
    if (k === 'equation' || k === 'raw_block') return false;
    if (k !== 'paragraph') return true;
    const x = n.textContent.trimEnd();
    return !x || /[.!?:][)\]”’"']*$/.test(x);
  }
  return true;
}
/** An English paper has next to no Chinese in it, apart from names. */
function chinese(s: EditorState, pos: number): boolean {
  if (s.doc.resolve(pos).parent.textContent.match(HAN)) return true;
  const x = s.doc.textContent;
  return (x.match(HAN)?.length ?? 0) * 20 > x.length;
}

const key = new PluginKey<{ was: string; kept: Set<string> }>('autofix');
/** Marks an automatic change, so that it becomes a step of its own for Ctrl+Z. */
export const isFix = (tr: { getMeta(k: PluginKey): unknown }) => !!tr.getMeta(key);
/** The correction for what stands before `pos`, as if `more` had been typed there. */
function find(s: EditorState, pos: number, more: string) {
  const at = placeAt(s, pos);
  if (!at) return null;
  const b = textBefore(s, pos),
    t = b.t + more;
  if (/[，。；：？！（）]$/.test(t)) at.han = chinese(s, pos);
  if (key.getState(s)!.kept.has(t.trimEnd())) return null;
  const f = fix(t, at);
  if (!f) return null;
  // Letters in italics, code, an index or a power are symbols.
  const a = b.at[f.from],
    z = f.to > f.from ? b.at[f.to - 1] : a;
  if (f.to > f.from && f.to <= b.at.length && z - a !== f.to - 1 - f.from) return null;
  let sign = false;
  const from = a ?? pos,
    to = Math.min(pos, (b.at[Math.max(f.from, Math.min(f.to, b.at.length) - 1)] ?? pos) + 1);
  if (from < to)
    s.doc.nodesBetween(from, to, (n) => {
      if (n.isText && n.marks.some((m) => m.type.name === 'code' || (f.text && /^(em|sub|sup)$/.test(m.type.name))))
        sign = true;
    });
  return sign ? null : { f, b, t };
}
function apply(v: EditorView, more = ''): boolean {
  const s = v.state,
    pos = s.selection.from,
    r = find(s, pos, more);
  if (!r) return false;
  const { f, b } = r,
    end = b.at.length;
  if (f.to > end) return false;
  const from = f.from < end ? b.at[f.from] : pos,
    to = f.to > f.from ? b.at[f.to - 1] + 1 : from,
    tr = s.tr;
  if (f.text)
    tr.replaceWith(
      from,
      to,
      s.schema.text(f.text, (s.doc.nodeAt(from) ?? s.doc.resolve(from).nodeBefore)?.marks ?? []),
    );
  else tr.delete(from, to);
  v.dispatch(tr.setMeta(key, { was: r.t.trimEnd() }));
  return true;
}
export const autofix = (on: () => boolean) =>
  new Plugin<{ was: string; kept: Set<string> }>({
    key,
    state: {
      init: () => ({ was: '', kept: new Set() }),
      // A correction that was taken back is not made again at the same place.
      apply(tr, old, _o, s) {
        const m = tr.getMeta(key) as { was: string } | undefined;
        if (m) return { ...old, was: m.was };
        if (!old.was || !tr.docChanged) return old;
        if (
          tr.getMeta('history$') &&
          s.selection.$from.parent.isTextblock &&
          textBefore(s, s.selection.from).t.trimEnd() === old.was
        )
          return { was: '', kept: new Set([...old.kept, old.was]) };
        return { ...old, was: '' };
      },
    },
    props: {
      handleTextInput(v, from, to, text) {
        if (
          !on() ||
          v.composing ||
          from !== to ||
          from !== v.state.selection.from ||
          !v.state.selection.empty ||
          !find(v.state, from, text)
        )
          return false;
        v.dispatch(v.state.tr.insertText(text).scrollIntoView());
        for (let i = 0; i < 3 && apply(v); i++);
        return true;
      },
      handleKeyDown(v, e) {
        if (
          on() &&
          e.key === 'Enter' &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          !v.composing &&
          v.state.selection.empty
        )
          for (let i = 0; i < 3 && apply(v, '\n'); i++);
        return false;
      },
      handleDOMEvents: {
        compositionend(v) {
          setTimeout(() => {
            if (on() && !v.isDestroyed && !v.composing && v.state.selection.empty) apply(v);
          });
          return false;
        },
      },
    },
  });
