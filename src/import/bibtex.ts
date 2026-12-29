import { inlineFromLatex, plainFromLatex } from '../latex/parse';
import { schema } from '../model/schema';
import type { Node as PMNode } from 'prosemirror-model';

export interface BibEntry {
  type: string;
  key: string;
  f: Record<string, string>;
}

export function parseBibtex(src: string): BibEntry[] {
  const out: BibEntry[] = [];
  const strings: Record<string, string> = {};
  let i = 0;
  const ws = () => {
    while (/\s/.test(src[i] ?? '')) i++;
  };
  const value = (): string => {
    let v = '';
    for (;;) {
      ws();
      if (src[i] === '{') {
        let d = 0;
        const s = i;
        do {
          if (src[i] === '\\') i++;
          else if (src[i] === '{') d++;
          else if (src[i] === '}') d--;
          i++;
        } while (d && i < src.length);
        v += src.slice(s + 1, i - 1);
      } else if (src[i] === '"') {
        let d = 0;
        const s = ++i;
        while (i < src.length && (src[i] !== '"' || d)) {
          if (src[i] === '\\') i++;
          else if (src[i] === '{') d++;
          else if (src[i] === '}') d--;
          i++;
        }
        v += src.slice(s, i++);
      } else {
        const m = /^[^\s,#}]+/.exec(src.slice(i, i + 200));
        if (!m) return v;
        i += m[0].length;
        v += strings[m[0].toLowerCase()] ?? m[0];
      }
      ws();
      if (src[i] === '#') {
        i++;
        continue;
      }
      return v;
    }
  };
  while ((i = src.indexOf('@', i)) >= 0) {
    const m = /^@(\w+)\s*[{(]/.exec(src.slice(i, i + 60));
    if (!m) {
      i++;
      continue;
    }
    i += m[0].length;
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'preamble') continue;
    let key = '';
    if (type !== 'string') {
      const c = src.indexOf(',', i);
      if (c < 0) break;
      key = src.slice(i, c).trim();
      i = c + 1;
    }
    const f: Record<string, string> = {};
    for (;;) {
      ws();
      if (src[i] === ',') {
        i++;
        continue;
      }
      const k = /^([\w:-]+)\s*=/.exec(src.slice(i, i + 80));
      if (!k) break;
      i += k[0].length;
      f[k[1].toLowerCase()] = value().replace(/\s+/g, ' ').trim();
    }
    if (type === 'string') Object.assign(strings, f);
    else out.push({ type, key: key.replace(/[^\w:.+/-]/g, '') || `ref${out.length + 1}`, f });
  }
  return out;
}

/** RIS, the "Refman/EndNote" download of IEEE Xplore, ScienceDirect and others. */
export function parseRis(src: string): BibEntry[] {
  const out: BibEntry[] = [];
  let cur: Record<string, string[]> | null = null;
  const TYPE: Record<string, string> = {
    JOUR: 'article',
    JFULL: 'article',
    CONF: 'inproceedings',
    CPAPER: 'inproceedings',
    CHAP: 'incollection',
    BOOK: 'book',
    THES: 'phdthesis',
    RPRT: 'techreport',
    STD: 'misc',
    ELEC: 'misc',
  };
  let last = '';
  for (const line of src.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^\s*([A-Z][A-Z0-9])  ?- ?(.*)$/.exec(line);
    if (!m) {
      if (cur && last && line.trim()) cur[last][cur[last].length - 1] += ' ' + line.trim();
      continue;
    }
    const [, tag, val] = m;
    if (tag === 'TY') {
      cur = { TY: [val.trim()] };
      last = '';
      continue;
    }
    if (!cur) continue;
    if (tag !== 'ER') {
      (cur[(last = tag)] ??= []).push(val.trim());
      continue;
    }
    const g = (...k: string[]) => {
      for (const x of k)
        if (cur![x]?.[0]) return cur![x][0].replace(/[{}%&#$_\\]/g, (c) => (c === '\\' ? '' : `\\${c}`));
      return '';
    };
    const type = TYPE[cur.TY[0]] ?? 'misc';
    const date = g('PY', 'Y1', 'DA'),
      year = /\d{4}/.exec(date)?.[0] ?? '',
      mon = /^\d{4}\/(\d{1,2})/.exec(g('DA', 'Y1'))?.[1] ?? '';
    const sp = g('SP'),
      ep = g('EP');
    const where = type === 'article' ? g('JO', 'T2', 'JF', 'JA') : g('T2', 'BT', 'JO');
    const f: Record<string, string> = {
      author: (cur.AU ?? cur.A1 ?? []).join(' and '),
      title: g('TI', 'T1'),
      volume: g('VL'),
      number: g('IS'),
      pages: sp && ep && sp !== ep ? `${sp}--${ep}` : sp,
      year,
      month: mon,
      doi: g('DO'),
      url: g('UR'),
      publisher: g('PB'),
      address: g('CY'),
      [type === 'article' || type === 'misc' ? 'journal' : 'booktitle']: where,
    };
    for (const k of Object.keys(f)) if (!f[k]) delete f[k];
    const key = `${(cur.AU ?? cur.A1 ?? ['ref'])[0].split(',')[0].replace(/[^\w]/g, '').toLowerCase()}${year}${(f.title ?? '').replace(/[^\w]/g, '').slice(0, 8).toLowerCase()}`;
    out.push({ type, key: key || `ref${out.length + 1}`, f });
    cur = null;
  }
  return out;
}

function splitAnd(s: string): string[] {
  const out: string[] = [];
  let d = 0,
    cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{') d++;
    if (s[i] === '}') d--;
    if (!d && /^\sand\s/i.test(s.slice(i, i + 5))) {
      out.push(cur);
      cur = '';
      i += 4;
    } else cur += s[i];
  }
  return [...out, cur].map((x) => x.trim()).filter(Boolean);
}
function person(raw: string): string {
  if (/^\{.*\}$/.test(raw)) return plainFromLatex(raw);
  const s = plainFromLatex(raw);
  let last: string, first: string;
  if (s.includes(',')) {
    const p = s.split(',').map((x) => x.trim());
    last = p[0];
    first = p[p.length - 1];
    if (p.length === 3) last += ' ' + p[1];
  } else {
    const w = s.split(/\s+/);
    let k = w.length - 1;
    while (k > 1 && /^[a-z]/.test(w[k - 1])) k--;
    last = w.slice(k).join(' ');
    first = w.slice(0, k).join(' ');
  }
  const ini = first
    .split(/\s+/)
    .filter(Boolean)
    .map((w) =>
      w
        .split('-')
        .filter(Boolean)
        .map((p) => p[0].toUpperCase() + '.')
        .join('-'),
    )
    .join(' ');
  return [ini, last].filter(Boolean).join(' ');
}
function people(raw: string): string {
  const all = splitAnd(raw),
    others = all.at(-1)?.toLowerCase() === 'others';
  if (others) all.pop();
  const p = all.map(person);
  if (others || p.length > 6) return `${p[0]} et al.`;
  return p.length < 3 ? p.join(' and ') : `${p.slice(0, -1).join(', ')}, and ${p.at(-1)}`;
}
const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];
const month = (m = '') => {
  const s = plainFromLatex(m).trim();
  const n = /^\d+$/.test(s)
    ? Number(s)
    : ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
        s.slice(0, 3).toLowerCase(),
      ) + 1;
  return MONTHS[n - 1] ?? s;
};

const SHORT = Object.fromEntries(
  'transactions Trans.|journal J.|letters Lett.|magazine Mag.|electronics Electron.|electronic Electron.|industrial Ind.|industry Ind.|informatics Informat.|applications Appl.|applied Appl.|transportation Transp.|electrification Electrific.|mechatronics Mechatronics|conversion Convers.|emerging Emerg.|selected Sel.|systems Syst.|system Syst.|technology Technol.|vehicular Veh.|vehicles Veh.|automatic Autom.|automation Autom.|sustainable Sustain.|delivery Del.|magnetics Magn.|dielectrics Dielectr.|electrical Elect.|insulation Insul.|science Sci.|sciences Sci.|communications Commun.|processing Process.|instrumentation Instrum.|measurement Meas.|proceedings Proc.|engineering Eng.|international Int.|propagation Propag.|microwave Microw.|techniques Techn.|networks Netw.|network Netw.|learning Learn.|cybernetics Cybern.|robotics Robot.|components Compon.|packaging Packag.|manufacturing Manuf.|reliability Rel.|materials Mater.|intelligent Intell.|nuclear Nucl.|information Inf.|aerospace Aerosp.|review Rev.|computers Comput.|computer Comput.|computing Comput.|society Soc.|consumer Consum.|electromagnetic Electromagn.|compatibility Compat.|superconductivity Supercond.|geoscience Geosci.|sensing Sens.|photonics Photon.|biomedical Biomed.|integrated Integr.|management Manage.|analysis Anal.|machine Mach.|knowledge Knowl.|mathematics Math.|mathematical Math.'
    .split('|')
    .map((x) => x.split(' ') as [string, string]),
);
/** "IEEE Transactions on Power Electronics" → "IEEE Trans. Power Electron.", for IEEE, IET and Proceedings titles. */
export function abbreviate(j: string): string {
  if (!/^(IEEE|IET|Proceedings of the IEEE|CSEE|CPSS)\b/i.test(j.trim()) || /\./.test(j) || /[\\{$]/.test(j)) return j;
  return j
    .trim()
    .replace(/\s*:\s*/g, ', ')
    .split(/\s+/)
    .filter((w, i) => !i || !/^(on|of|the|in|for|and|&)$/i.test(w))
    .map((w) => {
      const m = /^([A-Za-z]+)(\W*)$/.exec(w);
      return m && SHORT[m[1].toLowerCase()] ? SHORT[m[1].toLowerCase()] + m[2] : w;
    })
    .join(' ')
    .replace(/\bProc\. IEEE\b/, 'Proc. IEEE');
}

/** Formats an entry in IEEE reference style. */
export function formatEntry(e: BibEntry): PMNode {
  const f = e.f;
  const nodes: PMNode[] = [];
  const em = schema.marks.em.create();
  const t = (s: string) => {
    if (s) nodes.push(schema.text(s));
  };
  const tex = (s: string, italic = false) => {
    for (const n of inlineFromLatex(s)) nodes.push(italic && n.isText ? n.mark(em.addToSet(n.marks)) : n);
  };
  const parts: (() => void)[] = [];
  const add = (c: unknown, fn: () => void) => {
    if (c) parts.push(fn);
  };
  const au = f.author
    ? people(f.author)
    : f.editor
      ? people(f.editor) + (splitAnd(f.editor).length > 1 ? ', Eds.' : ', Ed.')
      : '';
  const pages = f.pages && f.pages.replace(/\s*-+\s*/g, '–').replace(/\s/g, '');
  const date = [month(f.month), f.year ?? f.date?.slice(0, 4)].filter(Boolean).join(' ');
  const pp = () => t((/[–,]/.test(pages!) ? 'pp. ' : 'p. ') + pages);
  add(au, () => t(au));
  const quoted = !['book', 'proceedings', 'manual', 'booklet'].includes(e.type);
  let glued = false;
  if (f.title && quoted)
    parts.push(() => {
      t('“');
      tex(f.title.replace(/[.,]$/, ''));
      t(/[?!]$/.test(f.title) ? '” ' : ',” ');
      glued = true;
    });
  if (f.title && !quoted)
    parts.push(() => {
      tex(f.title, true);
      if (f.edition) t(`, ${plainFromLatex(f.edition)} ed.`);
    });
  if (!f.url) {
    const u = /https?:\/\/[^\s}]+/.exec(f.howpublished ?? '')?.[0];
    if (u) f.url = u;
  }
  const doi = f.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
  switch (e.type) {
    case 'inproceedings':
    case 'conference':
    case 'incollection':
    case 'inbook':
      add(f.booktitle, () => {
        t('in ');
        tex(f.booktitle, true);
      });
      add(f.address ?? f.location, () => tex(f.address ?? f.location));
      add(date, () => t(date));
      add(pages, pp);
      break;
    case 'book':
    case 'proceedings':
    case 'manual':
    case 'booklet':
      add(f.publisher || date, () =>
        t(
          [
            [f.address, f.publisher]
              .filter(Boolean)
              .map((x) => plainFromLatex(x!))
              .join(': '),
            date,
          ]
            .filter(Boolean)
            .join(', '),
        ),
      );
      break;
    case 'phdthesis':
    case 'mastersthesis':
    case 'thesis':
      parts.push(() => t(e.type === 'mastersthesis' ? 'M.S. thesis' : 'Ph.D. dissertation'));
      add(f.school ?? f.institution, () => tex(f.school ?? f.institution));
      add(f.address, () => tex(f.address));
      add(date, () => t(date));
      break;
    default:
      add(f.journal ?? f.journaltitle, () => tex(abbreviate(f.journal ?? f.journaltitle), true));
      add(f.volume, () => t(`vol. ${plainFromLatex(f.volume)}`));
      add(f.number ?? f.issue, () => t(`no. ${plainFromLatex(f.number ?? f.issue)}`));
      add(pages, pp);
      add(f.organization, () => tex(f.organization));
      add(f.howpublished && !/\\url|https?:/.test(f.howpublished), () => tex(f.howpublished));
      add(f.institution, () => tex(f.institution));
      add(date, () => t(date));
      add(!f.journal && f.eprint, () => t(`arXiv:${f.eprint}`));
  }
  add(doi, () => t(`doi: ${doi}`));
  const online = () => t(`[Online]. Available: ${plainFromLatex(f.url)}`);
  add(!doi && f.url, online);
  parts.forEach((p, i) => {
    if (i && !glued) {
      const last = nodes.at(-1)?.text ?? '';
      t(p === online && !last.endsWith('.') ? '. ' : /\bed\.$/.test(last) || p === online ? ' ' : ', ');
    }
    glued = false;
    p();
  });
  if (!/\/\S*$/.test(nodes.at(-1)?.text ?? '') || doi) t('.');
  // Merge neighbouring text so the document stays minimal.
  return schema.nodes.bibitem.create(
    { id: e.key },
    nodes.length ? schema.nodes.paragraph.create(null, nodes).content : null,
  );
}
