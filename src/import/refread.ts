/** Reads what somebody pastes as references: BibTeX, RIS, EndNote, and lists in the usual styles, also mixed. */
import type { Node as PMNode } from 'prosemirror-model';
import { formatEntry, parseBibtex, parseRis, type BibEntry } from './bibtex';
import { dressRef, parseRef } from '../model/fields';
import { splitRefs } from '../editor/paste';
import { newId, schema } from '../model/schema';

/** `known`: its parts were found, so the box can show them as fields. */
export interface Found {
  node: PMNode;
  known: boolean;
}
const tex = (s: string) =>
  s
    .trim()
    .replace(/\\/g, '')
    .replace(/[{}%&#$_]/g, (c) => `\\${c}`);
const clean = (f: Record<string, string>) => {
  for (const k of Object.keys(f)) if (!f[k]) delete f[k];
  return f;
};
const HAN = /[\u3400-\u9fff]/,
  PAGES = '[\\dA-Za-z]+(?:\\s*[-–—]+\\s*[\\dA-Za-z]+)?';
/** "Bee A B, Dee C, et al" and "Bee, A. B., & Dee, C." become "Bee, A. B. and Dee, C.". Null when it does not look like names. */
function names(s: string): string | null {
  let t = s.trim().replace(/[.,，]\s*$/, (c) => (/\b[A-Z]\.$/.test(s.trim()) ? c : '')),
    more = '';
  const etal = /[,，]?\s*(?:et\.? al\.?|等|\.\.\.|…)$/i.exec(t);
  if (etal) {
    t = t.slice(0, etal.index);
    more = ' and others';
  }
  if (!t || /\d/.test(t) || t.length > 600) return null;
  if (HAN.test(t)) {
    const l = t.split(/[,，、;；]\s*/);
    return l.every((x) => /^[\u3400-\u9fff·]{2,12}$/.test(x)) ? l.map((x) => `{${x}}`).join(' and ') + more : null;
  }
  const init = /^(?:\p{Lu}\.?[\s-]*){1,4}$/u,
    dots = (x: string) =>
      [...x.matchAll(/(-?)\s*(\p{Lu})/gu)].map((m, i) => `${m[1] || (i ? ' ' : '')}${m[2]}.`).join(''),
    parts = t.replace(/\s*(?:,\s*)?(?:&|\band\b)\s*/g, ', ').split(/,\s*/),
    out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (!p) return null;
    if (parts[i + 1] !== undefined && init.test(parts[i + 1].trim())) {
      out.push(`${tex(p)}, ${dots(parts[++i])}`);
      continue;
    }
    const m = /^(.+?)\s+((?:\p{Lu}\.?[\s-]*){1,3})$/u.exec(p);
    if (!m || !/\p{Ll}/u.test(m[1])) return null;
    out.push(`${tex(m[1])}, ${dots(m[2])}`);
  }
  return out.length ? out.join(' and ') + more : null;
}
/** The full names of the MLA style: "Bee, Ann, and Carl Dee". */
function fullNames(s: string): string | null {
  const t = s.trim().replace(/\.$/, ''),
    m = /^([^,]+), ([^,]+?)(?:,? et al|((?:, (?!and )[^,]+)*),? and ([^,]+))?$/.exec(t);
  if (!m || /\d/.test(t)) return null;
  if (/, et al$/.test(t)) return `${tex(m[1])}, ${tex(m[2])} and others`;
  return [
    `${tex(m[1])}, ${tex(m[2])}`,
    ...(m[3] ?? '').split(', ').filter(Boolean).map(tex),
    ...(m[4] ? [tex(m[4])] : []),
  ].join(' and ');
}
/** One reference in APA, MLA or GB/T 7714 style, as Google Scholar and CNKI give them. Null when it is in another one. */
export function readStyled(line: string): BibEntry | null {
  let s = line.trim().replace(/\s+/g, ' '),
    doi = '',
    url = '';
  const d = /[\s,.]*(?:doi:?\s*|DOI[:：]\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/\S+?)\.?$/i.exec(s);
  if (d) {
    doi = d[1];
    s = s.slice(0, d.index) + '.';
  } else {
    const u = /[\s,.]+(https?:\/\/\S+?)\.?$/.exec(s);
    if (u) {
      url = u[1];
      s = s.slice(0, u.index) + '.';
    }
  }
  const made = (type: string, author: string | null, f: Record<string, string>): BibEntry | null =>
    author ? { type, key: newId('ref'), f: clean({ author, ...f, doi, url: doi ? '' : url }) } : null;
  let m: RegExpExecArray | null;
  // GB/T 7714: Bee A, Dee C. Title[J]. Journal, 2020, 35(4): 100-110.
  if ((m = /^(.+?)[.．]\s*([^[\]]+?)\s*\[([JCMDRSNP])(?:\/OL)?\]\s*(.*)$/.exec(s))) {
    let who = m[1],
      title = m[2];
    for (let a = names(who), at = title.indexOf('. '); !a && at > 0; at = title.indexOf('. ')) {
      who += `. ${title.slice(0, at)}`;
      title = title.slice(at + 2);
      a = names(who);
    }
    const a = names(who),
      rest = m[4].replace(/^[.．]?\s*(?:\/\/\s*)?/, '').replace(/[.．]\s*$/, ''),
      k = m[3];
    let r: RegExpExecArray | null;
    if (
      k === 'J' &&
      (r = new RegExp(
        `^(.+?)[,，]\\s*(\\d{4})(?:[,，]\\s*(\\d+))?(?:\\s*[(（]([^)）]+)[)）])?(?:\\s*[:：]\\s*(${PAGES}))?$`,
      ).exec(rest))
    )
      return made('article', a, {
        title: tex(title),
        journal: tex(r[1]),
        year: r[2],
        volume: r[3],
        number: tex(r[4] ?? ''),
        pages: r[5],
      });
    if (
      k === 'C' &&
      (r = new RegExp(
        `^(.+?)(?:[.．]\\s*([^.:：]+)[:：]\\s*([^,，]+?))?[,，]\\s*(\\d{4})(?:\\s*[:：]\\s*(${PAGES}))?$`,
      ).exec(rest))
    )
      return made('inproceedings', a, {
        title: tex(title),
        booktitle: tex(r[1]),
        address: tex(r[2] ?? ''),
        year: r[4],
        pages: r[5],
      });
    if (
      (k === 'M' || k === 'D') &&
      (r = new RegExp(`^(?:([^.:：]+)[:：]\\s*)?(.+?)[,，]\\s*(\\d{4})(?:\\s*[:：]\\s*(${PAGES}))?$`).exec(rest))
    )
      return made(k === 'M' ? 'book' : 'phdthesis', a, {
        title: tex(title),
        address: tex(r[1] ?? ''),
        [k === 'M' ? 'publisher' : 'school']: tex(r[2]),
        year: r[3],
      });
    return null;
  }
  // APA: Bee, A., & Dee, C. (2020). Title. Journal, 35(4), 100–110.
  if ((m = /^(.+?)\s*\((\d{4})[a-z]?(?:, ([A-Z][a-z]+)[^)]*)?\)\.\s*(.+)$/.exec(s))) {
    const a = names(m[1]),
      rest = m[4].replace(/\.\s*$/, ''),
      f = { year: m[2], month: m[3] ?? '' };
    let r: RegExpExecArray | null;
    if ((r = new RegExp(`^(.+?[?!.])\\s+In\\s+(.+?)(?:\\s*\\(pp?\\. (${PAGES})\\))?(?:\\.\\s*[^.]+)?$`).exec(rest)))
      return made('inproceedings', a, { ...f, title: tex(r[1].replace(/\.$/, '')), booktitle: tex(r[2]), pages: r[3] });
    if (
      (r = new RegExp(
        `^(.+?[?!.])\\s+([^.?!]+?(?:\\.[^.?!]+)*?),\\s*(\\d+)(?:\\s*\\(([^)]+)\\))?(?:,\\s*(?:Article\\s+)?(${PAGES}))?$`,
      ).exec(rest))
    )
      return made('article', a, {
        ...f,
        title: tex(r[1].replace(/\.$/, '')),
        journal: tex(r[2]),
        volume: r[3],
        number: tex(r[4] ?? ''),
        pages: r[5],
      });
    return null;
  }
  // Harvard: Bee, A. and Dee, C., 2020. Title. Journal, 35(4), pp.100-110.
  if (
    (m = new RegExp(
      `^(.+?),\\s*((?:19|20)\\d{2})[a-z]?\\.\\s+(.+?[.?!])\\s+([^.?!]+?(?:\\.[^.?!]+)*?),\\s*(\\d+)(?:\\s*\\(([^)]+)\\))?(?:,\\s*pp?\\.\\s*(${PAGES}))?\\.?$`,
    ).exec(s)) &&
    names(m[1])
  )
    return made('article', names(m[1]), {
      title: tex(m[3].replace(/\.$/, '')),
      journal: tex(m[4]),
      year: m[2],
      volume: m[5],
      number: tex(m[6] ?? ''),
      pages: m[7],
    });
  // Vancouver: Bee A, Dee C. Title. Journal. 2020 Mar 3;35(4):100-10.
  if (
    (m = new RegExp(
      `^(.+?)\\.\\s+(.+?[.?!])\\s+([^?!]+?)\\.\\s*((?:19|20)\\d{2})(?:\\s+([A-Z][a-z]{2})[^;]*)?;\\s*(\\d+)(?:\\s*\\(([^)]+)\\))?(?::\\s*(${PAGES}))?\\.?$`,
    ).exec(s)) &&
    names(m[1])
  ) {
    const p = /^(\d+)\s*[-–]\s*(\d+)$/.exec(m[8] ?? ''),
      pages = p && p[2].length < p[1].length ? `${p[1]}-${p[1].slice(0, p[1].length - p[2].length)}${p[2]}` : m[8];
    return made('article', names(m[1]), {
      title: tex(m[2].replace(/\.$/, '')),
      journal: tex(m[3]),
      year: m[4],
      month: m[5] ?? '',
      volume: m[6],
      number: tex(m[7] ?? ''),
      pages,
    });
  }
  // MLA: Bee, Ann, and Carl Dee. "Title." Journal 35.4 (2020): 100-110. Chicago: Journal 35, no. 4 (2020): 100-110.
  if (
    (m = new RegExp(
      `^(.+?\\.)\\s*[“"](.+?)[.,]?[”"]\\s*(.+?)\\s+(\\d+)(?:(?:\\.|,\\s*no\\.\\s*)(\\d+(?:[-–]\\d+)?))?\\s*\\((?:[A-Z][a-z]+\\.?(?: \\d+,)? )?(\\d{4})\\)(?::\\s*(${PAGES}))?\\.?$`,
    ).exec(s))
  )
    return made('article', fullNames(m[1]), {
      title: tex(m[2]),
      journal: tex(m[3]),
      volume: m[4],
      number: m[5],
      year: m[6],
      pages: m[7],
    });
  return null;
}
/** EndNote's own export: %A Author, %T Title. */
function readEnw(s: string): BibEntry[] {
  return s
    .split(/^(?=%0 )/m)
    .filter((x) => /^%0 /.test(x))
    .map((x) => {
      const all: Record<string, string[]> = {};
      for (const m of x.matchAll(/^%(\S) (.*)$/gm)) (all[m[1]] ??= []).push(m[2].trim());
      const g = (k: string) => tex(all[k]?.[0] ?? ''),
        kind = all[0]?.[0] ?? '',
        type = /Conference/i.test(kind)
          ? 'inproceedings'
          : /^Book$/i.test(kind)
            ? 'book'
            : /Thesis/i.test(kind)
              ? 'phdthesis'
              : /Journal/i.test(kind)
                ? 'article'
                : 'misc',
        pub = g('I');
      return {
        type,
        key: newId('ref'),
        f: clean({
          author: (all.A ?? []).map(tex).join(' and '),
          title: g('T'),
          journal: g('J') || (type === 'article' || type === 'misc' ? g('B') : ''),
          booktitle: type === 'inproceedings' ? g('B') : '',
          volume: g('V'),
          number: g('N'),
          pages: (all.P?.[0] ?? '').replace(/-+/, '--'),
          year: g('D'),
          doi: all.R?.[0] ?? '',
          url: all.U?.[0] ?? '',
          [type === 'phdthesis' ? 'school' : 'publisher']: pub,
        }),
      };
    });
}
/** What IEEE Xplore gives under "Cite This": the list of keywords goes, and a journal is no conference. */
const xplore = (s: string) =>
  s
    .replace(/\s*\bkeywords:\s*\{[^{}]*\}[,.;]?/gi, '')
    .replace(/([,.?!][”"]\s*)in\s+(?=([^“”"\n]{3,200}?),\s*vol\.)/g, (all, a: string, name: string) =>
      /\b(?:Conf|Congr|Symp|Workshop|Meeting|Expo|Proceedings of the \d|Lecture Notes)|^\d{4}\b|\b(?:19|20)\d\d\b/i.test(
        name,
      ) ||
      !/\b(?:Transactions|Trans\.|Journal|J\.|Letters|Lett\.|Magazine|Mag\.|Access|Reviews|Surveys|Spectrum|Proceedings of the IEEE|Proc\. IEEE$)/i.test(
        name,
      )
        ? all
        : a,
    );
/** What was pasted, one entry for each reference, in the order it stood there. */
export function readRefs(src: string): Found[] {
  const s = xplore(src.replace(/\r\n?/g, '\n')),
    out: Found[] = [],
    known = (l: BibEntry[]) => {
      for (const e of l) out.push({ node: formatEntry(e), known: true });
    };
  const strings = [...s.matchAll(/@string\s*[{(].*[})]\s*$/gim)].map((m) => m[0]).join('\n');
  const text = (t: string) => {
    for (const line of t.trim() ? splitRefs(t) : []) {
      const e = readStyled(line);
      if (e) {
        known([e]);
        continue;
      }
      const f = dressRef(schema.nodes.paragraph.create(null, schema.text(line)).content);
      out.push({ node: schema.nodes.bibitem.create({ id: newId('ref') }, f), known: parseRef(f).type !== 'text' });
    }
  };
  // Blocks of code are taken out where they stand; what lies between them is text.
  let i = 0;
  for (;;) {
    const rest = s.slice(i),
      m = /@\w+\s*[{(]|^\s*TY  ?-.*$|^%0 .*$/m.exec(rest);
    if (!m) {
      text(rest);
      return out;
    }
    text(rest.slice(0, m.index));
    const from = i + m.index;
    let to: number;
    if (m[0].trimStart()[0] === '@') {
      let d = 0;
      to = from + m[0].length - 1;
      do {
        const c = s[to];
        if (c === '\\') to++;
        else if (/[{(]/.test(c) && (c === '{' || !d)) d++;
        else if (c === '}' || (c === ')' && d === 1 && m[0].endsWith('('))) d--;
        to++;
      } while (d > 0 && to < s.length);
      const got = parseBibtex(`${strings}\n${s.slice(from, to)}`);
      if (d > 0) {
        known(parseBibtex(`${strings}\n${s.slice(from)}`));
        return out;
      }
      known(got);
    } else if (/TY/.test(m[0])) {
      const e = /^\s*ER  ?-.*$/m.exec(s.slice(from));
      to = e ? from + e.index + e[0].length : s.length;
      known(parseRis(s.slice(from, to)));
    } else {
      const e = /\n\s*\n|\n(?=%0 )/.exec(s.slice(from + 1));
      to = e ? from + 1 + e.index : s.length;
      known(readEnw(s.slice(from, to)));
    }
    i = to;
  }
}

export interface Listed {
  id: string;
  text: string;
}
const doiOf = (t: string) =>
    /10\.\d{4,9}\/[^\s,;]+/
      .exec(t)?.[0]
      .replace(/[.)]+$/, '')
      .toLowerCase(),
  titleOf = (t: string) =>
    /“([^”]{12,})”/
      .exec(t)?.[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
/** Takes out what the list has already: the same paper under another key is still the same paper. New ones get a key of their own when theirs is taken. */
export function newOnes(
  found: Found[],
  have: Listed[],
): { add: Found[]; /** For every one that was pasted, the entry it is now. */ ids: string[]; twice: number } {
  const all = [...have],
    add: Found[] = [],
    ids: string[] = [];
  let twice = 0;
  for (const f of found) {
    const t = f.node.textContent,
      same = all.find((i) =>
        doiOf(t) && doiOf(i.text)
          ? doiOf(t) === doiOf(i.text)
          : (!!titleOf(t) && titleOf(t) === titleOf(i.text)) || i.text === t,
      );
    if (same) {
      twice++;
      ids.push(same.id);
      continue;
    }
    const id = all.some((i) => i.id === f.node.attrs.id) ? newId('ref') : (f.node.attrs.id as string);
    add.push({ ...f, node: f.node.type.create({ id }, f.node.content) });
    all.push({ id, text: t });
    ids.push(id);
  }
  return { add, ids, twice };
}
