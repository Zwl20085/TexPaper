import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { schema } from '../model/schema';

const M = schema.marks;
export interface Word {
  from: number;
  to: number;
  word: string;
}
const known = new Map<string, boolean>();
let worker: Worker | null = null,
  asked = 0;
const wait = new Map<number, (r: string[]) => void>();
const list = (k: string) => new Set<string>(JSON.parse(localStorage.getItem(k) || '[]') as string[]);
let own = list('dictionary');
const skip = new Set<string>();
export const opts = {
  get on() {
    return localStorage.getItem('spell') !== '0';
  },
  set on(v: boolean) {
    localStorage.setItem('spell', v ? '1' : '0');
  },
  get lang(): 'us' | 'gb' {
    return localStorage.getItem('spellLang') === 'gb' ? 'gb' : 'us';
  },
  set lang(v: 'us' | 'gb') {
    localStorage.setItem('spellLang', v);
    known.clear();
  },
  get auto() {
    return localStorage.getItem('autocorrect') !== '0';
  },
  set auto(v: boolean) {
    localStorage.setItem('autocorrect', v ? '1' : '0');
  },
};
function ask(q: { check?: string[]; suggest?: string }): Promise<string[]> {
  worker ??= (() => {
    const w = new Worker(new URL('./spell.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; out: string[] }>) => {
      wait.get(e.data.id)?.(e.data.out);
      wait.delete(e.data.id);
    };
    w.onerror = () => {
      for (const f of wait.values()) f([]);
      wait.clear();
    };
    return w;
  })();
  return new Promise((ok) => {
    const id = ++asked;
    wait.set(id, ok);
    worker!.postMessage({ id, lang: opts.lang, ...q });
  });
}
export const suggest = (w: string) => ask({ suggest: w });
const fine = (w: string) => own.has(w.toLowerCase()) || skip.has(w.toLowerCase());
export const ignore = (w: string) => void skip.add(w.toLowerCase());
/** Another window may have learned words since. */
export const relearn = () => {
  own = list('dictionary');
};
export const learn = (w: string) => {
  relearn();
  own.add(w.toLowerCase());
  localStorage.setItem('dictionary', JSON.stringify([...own]));
};
export const learned = () => [...own].sort();
export const forget = (w: string) => {
  relearn();
  own.delete(w);
  localStorage.setItem('dictionary', JSON.stringify([...own]));
};

const cache = new WeakMap<PMNode, Word[]>();
/** The words of a text block that a dictionary can judge, by offset. Symbols, code, names of quantities and addresses are left out. */
export function wordsOf(b: PMNode): Word[] {
  let out = cache.get(b);
  if (out) return out;
  out = [];
  let text = '';
  b.forEach((n) => {
    text += !n.isText
      ? '\ufffc'.repeat(n.nodeSize)
      : n.marks.some((m) => m.type === M.code || m.type === M.del || m.type === M.sup || m.type === M.sub)
        ? '\ufffb'.repeat(n.text!.length)
        : n.text;
  });
  text = text.replace(/(?:\b(?:https?|ftp):\/\/|\bwww\.|\bdoi:)[^\s\ufffc]*/gi, (u) => '\ufffb'.repeat(u.length));
  for (const t of text.matchAll(/[^\s\ufffc—–/()[\]]+/g)) {
    if (/[@\\_=]|\w\.\w|:\/\/|\d/.test(t[0]) || t[0].includes('\ufffb')) continue;
    for (const w of t[0].matchAll(/[A-Za-zÀ-ɏ]+(?:['’][A-Za-z]+)*/g)) {
      const x = w[0].replace(/['’]s$/, '');
      if (x.length < 3 || /[a-zÀ-ɏ]?[A-Z].*[A-Z]|[a-z][A-Z]/.test(x)) continue;
      const from = t.index! + w.index!;
      out.push({ from, to: from + x.length, word: x.replace('’', "'") });
    }
  }
  cache.set(b, out);
  return out;
}
const SKIP = new Set(['authors', 'bibitem', 'bio_name', 'thanks']);
export function blocksOf(doc: PMNode, f: (n: PMNode, pos: number) => void) {
  doc.descendants((n, p) => {
    if (SKIP.has(n.type.name)) return false;
    if (n.type.name === 'nomenclature') {
      n.descendants((x, o, _p, i) => {
        if (x.type.name === 'table_cell' && !i) return false;
        if (x.isTextblock) {
          f(x, p + 1 + o);
          return false;
        }
        return true;
      });
      return false;
    }
    if (n.isTextblock) {
      f(n, p);
      return false;
    }
    return !n.isAtom;
  });
}
/** Names from the author line and the reference list are not slips. */
function names(doc: PMNode): Set<string> {
  const s = new Set<string>();
  doc.forEach((n) => {
    if (['authors', 'bibliography', 'thanks', 'biography'].includes(n.type.name))
      for (const w of n.textContent.matchAll(/[A-ZÀ-ɏ][A-Za-zÀ-ɏ]{2,}/g)) s.add(w[0]);
  });
  return s;
}

export const spellKey = new PluginKey<DecorationSet>('spell');
export const spelling = new Plugin<DecorationSet>({
  key: spellKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, old) =>
      (tr.getMeta(spellKey) as DecorationSet | undefined) ?? (tr.docChanged ? old.map(tr.mapping, tr.doc) : old),
  },
  props: { decorations: (s) => spellKey.getState(s) },
  view: (v) => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number) => {
      clearTimeout(t);
      t = setTimeout(() => void refresh(v, true), ms);
    };
    later(900);
    return {
      update(v2, old) {
        if (v2.state.doc !== old.doc) later(500);
        else if (held && !v2.state.selection.eq(old.selection)) later(60);
      },
      destroy() {
        clearTimeout(t);
      },
    };
  },
});
let held = false,
  round = 0;
/** Marks the misspelled words. The word that is being typed waits until the cursor has left it. */
export async function refresh(v: EditorView, typing = false) {
  const mine = ++round;
  if (!opts.on) {
    if (spellKey.getState(v.state)?.find().length)
      v.dispatch(v.state.tr.setMeta(spellKey, DecorationSet.empty).setMeta('addToHistory', false));
    return;
  }
  const need = new Set<string>();
  blocksOf(v.state.doc, (n) => {
    for (const w of wordsOf(n)) if (!known.has(w.word)) need.add(w.word);
  });
  if (need.size) {
    const all = [...need],
      lang = opts.lang,
      bad = new Set(await ask({ check: all }));
    if (lang === opts.lang) for (const w of all) known.set(w, !bad.has(w));
  }
  if (mine !== round || v.isDestroyed || v.composing) return;
  const who = names(v.state.doc),
    at = typing && v.state.selection.empty ? v.state.selection.head : -1,
    d: Decoration[] = [];
  held = false;
  blocksOf(v.state.doc, (n, p) => {
    for (const w of wordsOf(n))
      if (known.get(w.word) === false && !fine(w.word) && !who.has(w.word)) {
        const a = p + 1 + w.from,
          b = p + 1 + w.to;
        if (at === b) {
          held = true;
          continue;
        }
        d.push(Decoration.inline(a, b, { class: 'typo' }, { word: w.word }));
      }
  });
  const old = spellKey.getState(v.state)!.find();
  if (old.length === d.length && old.every((x, i) => x.from === d[i].from && x.to === d[i].to)) return;
  v.dispatch(v.state.tr.setMeta(spellKey, DecorationSet.create(v.state.doc, d)).setMeta('addToHistory', false));
}
export const typos = (s: EditorState): Word[] =>
  (spellKey.getState(s)?.find() ?? [])
    .map((d) => ({ from: d.from, to: d.to, word: (d.spec as { word: string }).word }))
    .sort((a, b) => a.from - b.from);
export const typoAt = (s: EditorState, pos: number) => typos(s).find((w) => w.from <= pos && w.to >= pos);
/** Puts another word in place of one, in the same format. */
export const swap = (v: EditorView, w: Word, by: string) => {
  const marks = v.state.doc.resolve(w.from).marksAcross(v.state.doc.resolve(w.to)) ?? [];
  const tr = v.state.tr.replaceWith(w.from, w.to, schema.text(by, marks));
  v.dispatch(tr);
};
export function next(v: EditorView): Word | null {
  const l = typos(v.state);
  if (!l.length) return null;
  const p = v.state.selection.to,
    w = l.find((x) => x.from >= p) ?? l[0];
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, w.from, w.to)).scrollIntoView());
  return w;
}
