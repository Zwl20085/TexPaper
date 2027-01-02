import { createHash } from 'node:crypto';
import type { Node as PMNode } from 'prosemirror-model';
import { toLatex } from '../latex/export';
import { citesAt, citeText, computeNumbering, refText, type Numbering } from '../model/numbering';
import { isBook } from '../model/layout';
import { blankDoc, schema } from '../model/schema';
import { fail } from './fail';

/** One piece of the paper as an agent sees it. The handle is made from the content, so it stays the same while other places change, and is gone once this one has. */
export interface Block {
  handle: string;
  pos: number;
  node: PMNode;
  kind: string;
  /** "Fig. 3", "(4)", "II-A". */ num: string;
  /** As it reads with all tracked changes accepted. */ latex: string;
  changed: boolean;
  /** Handles of the headings above it. */ under: string[];
}
const KIND: Record<string, string> = {
  paragraph: 'text',
  heading: 'heading',
  equation: 'equation',
  figure: 'figure',
  table_block: 'table',
  nomenclature: 'nomenclature',
  bullet_list: 'list',
  ordered_list: 'list',
  raw_block: 'latex',
  biography: 'biography',
  bibliography: 'references',
};
const FRONT = ['title', 'authors', 'thanks', 'abstract', 'keywords'];
/** A node as it reads with all changes accepted, or null when nothing of it stays. */
function accepted(n: PMNode): PMNode | null {
  if (n.isInline)
    return n.marks.some((m) => m.type.name === 'del') ? null : n.mark(n.marks.filter((m) => m.type.name !== 'ins'));
  const tc = n.attrs.tc as { kind: string } | null | undefined;
  if (tc?.kind === 'del' && !n.isTextblock) return null;
  const kids: PMNode[] = [];
  n.forEach((c) => {
    const k = accepted(c);
    if (k) kids.push(k);
  });
  if (tc?.kind === 'del' && !kids.length) return null;
  if (/^(list_item|bullet_list|ordered_list)$/.test(n.type.name) && n.childCount && !kids.length) return null;
  return n.type.create(tc ? { ...n.attrs, tc: null } : n.attrs, kids, n.marks);
}
/** The whole paper that way, and where each of its blocks stands in the real one. */
export function acceptedDoc(doc: PMNode): { doc: PMNode; from: Map<number, number> } {
  const kids: PMNode[] = [],
    from = new Map<number, number>();
  let at = 0;
  const put = (n: PMNode, p: number) => {
    kids.push(n);
    from.set(at, p);
    at += n.nodeSize;
  };
  doc.forEach((n, p, i) => {
    if (n.type.name === 'bibliography' && kids.length === 5) put(schema.nodes.paragraph.create(), -1);
    const k = accepted(n);
    if (k) put(k, p);
    else if (i < 5 || n.type.name === 'bibliography') put(n.type.createAndFill(n.attrs)!, p);
  });
  return { doc: doc.type.create(doc.attrs, kids), from };
}
const clean = (s: string) =>
  s
    .replace(/ch\d+@/g, '')
    .replace(/\\label\{ix:\d+\}/g, '')
    .replace(/\\IEEEPARstart\{([^{}]*)\}\{([^{}]*)\}(?!\\fsize)/g, '$1$2')
    .replace(/\\shortstart\{\}/g, '')
    .replace(/^\\emptyline$/, '')
    .replace(/^\\(mainmatter|appendix|appendices)\n/gm, '')
    .trim();
/** The LaTeX of a line of text that has no place of its own in the output, such as a reference. */
const lineTex = (n: PMNode, num: Numbering) => {
  const b = blankDoc(),
    N = schema.nodes,
    one = N.doc.create(
      { ...b.attrs, layout: { dropCap: false }, preamble: '' },
      [0, 1, 2, 3, 4].map((i) => b.child(i)).concat(N.paragraph.create(null, accepted(n)?.content), b.lastChild!),
    );
  return clean(
    toLatex(one, { numbering: num }).parts.find(
      ([p]) => p >= [0, 1, 2, 3, 4].reduce((a, i) => a + one.child(i).nodeSize, 0),
    )?.[1] ?? '',
  );
};
const isChanged = (n: PMNode) => {
  let hit = !!n.attrs.tc;
  n.descendants((c) => {
    if (c.attrs.tc || c.marks.some((m) => m.type.name === 'ins' || m.type.name === 'del')) hit = true;
    return !hit;
  });
  return hit;
};

export function blocksOf(doc: PMNode, num: Numbering = computeNumbering(doc)): Block[] {
  const out: Block[] = [],
    seen = new Map<string, number>(),
    at = new Map([...num.targets].map(([, t]) => [t.pos, t]));
  const book = isBook(doc);
  const full = new Map(toLatex(doc, { numbering: num }).parts),
    view = acceptedDoc(doc),
    final = new Map(toLatex(view.doc).parts.map(([p, t]) => [view.from.get(p)!, t]));
  const above: { level: number; handle: string }[] = [];
  const add = (pos: number, node: PMNode, kind: string, latex: string, key: string, n = '') => {
    let handle = kind;
    if (!FRONT.includes(kind) && kind !== 'reference') {
      const h = createHash('sha1').update(key).digest('hex').slice(0, 6),
        k = (seen.get(h) ?? 0) + 1;
      seen.set(h, k);
      handle = k > 1 ? `${h}.${k}` : h;
    } else if (kind === 'reference') handle = `ref:${node.attrs.id}`;
    out.push({ handle, pos, node, kind, num: n, latex, changed: isChanged(node), under: above.map((x) => x.handle) });
    return handle;
  };
  doc.forEach((n, pos, i) => {
    if (i < 5) {
      const paras: string[] = [];
      if (i === 2)
        n.forEach((c) => {
          paras.push(lineTex(c, num));
        });
      add(pos, n, FRONT[i], i === 2 ? paras.filter(Boolean).join('\n\n') : lineTex(n, num), '');
      return;
    }
    if (n.type.name === 'bibliography') {
      above.length = 0;
      n.forEach((b, o) => {
        add(
          pos + 1 + o,
          b,
          'reference',
          lineTex(b, num),
          '',
          num.targets.get(b.attrs.id)?.num ? `[${num.targets.get(b.attrs.id)!.num}]` : '',
        );
      });
      return;
    }
    const src = full.get(pos);
    if (src === undefined || !final.has(pos)) return;
    const t = at.get(pos),
      head = n.type.name === 'heading';
    if (head) {
      const l = book && n.attrs.style === 'part' ? 0 : n.attrs.level;
      while (above.length && above.at(-1)!.level >= l) above.pop();
    }
    const key = clean(src).replace(/\\label\{(?:sec|eq|fig|tab):[0-9a-z]+\}/g, ''),
      h = add(
        pos,
        n,
        KIND[n.type.name] ?? n.type.name,
        clean(final.get(pos) ?? ''),
        key,
        head ? (num.headings.get(pos) ?? '').trim() : t && !t.raw ? refText(t, false) : '',
      );
    if (head) {
      out.at(-1)!.under = above.map((x) => x.handle);
      above.push({ level: book && n.attrs.style === 'part' ? 0 : n.attrs.level, handle: h });
    }
  });
  return out;
}
/** Plain words, with the numbers that the reader sees. Struck text is left out. */
export function toText(n: PMNode, num: Numbering, pos: number): string {
  const cites = citesAt(num, pos);
  const inl = (p: PMNode) => {
    let s = '';
    p.forEach((c) => {
      if (c.marks.some((m) => m.type.name === 'del')) return;
      const a = c.attrs;
      s += c.isText
        ? c.text
        : ((
            {
              inline_math: () => `$${a.latex}$`,
              citation: () => citeText(a.ids, cites),
              crossref: () => refText(num.targets.get(a.target), a.bare) + (a.sub ? `(${a.sub})` : ''),
              footnote: () => ` (footnote: ${a.text})`,
              hard_break: () => '\n',
              raw_inline: () => a.latex,
            } as Record<string, () => string>
          )[c.type.name]?.() ?? '');
    });
    return s.replace(/\u00a0/g, ' ').trim();
  };
  if (n.attrs.tc?.kind === 'del' && !n.isTextblock) return '';
  if (n.isTextblock) return inl(n);
  const kids = (sep: string) => {
    const o: string[] = [];
    n.forEach((c) => {
      const t = toText(c, num, pos);
      if (t) o.push(t);
    });
    return o.join(sep);
  };
  switch (n.type.name) {
    case 'equation':
      return `$$${n.attrs.latex}$$`;
    case 'raw_block':
      return n.attrs.latex;
    case 'figure':
      return `${n.attrs.images.map((i: { asset: string; sub: string }) => `${i.asset ? `picture ${i.asset}` : 'empty cell'}${i.sub ? ` (${i.sub})` : ''}`).join(', ')}\nCaption: ${kids('')}`;
    case 'table_block':
      return `Caption: ${toText(n.child(0), num, pos)}\n${toText(n.child(1), num, pos)}`;
    case 'table_row': {
      const o: string[] = [];
      n.forEach((c) => {
        o.push(toText(c, num, pos).replace(/\s*\n\s*/g, ' '));
      });
      return o.join(' | ');
    }
    case 'bullet_list':
    case 'ordered_list': {
      const o: string[] = [];
      n.forEach((c, _o, i) => {
        o.push(`${n.type.name === 'bullet_list' ? '-' : `${i + 1}.`} ${toText(c, num, pos).replace(/\n/g, '\n  ')}`);
      });
      return o.join('\n');
    }
  }
  return kids('\n');
}
export function pick(list: Block[], handle: string): Block {
  const h = handle.trim().replace(/^\[|\]$/g, ''),
    b = list.find((x) => x.handle === h);
  if (b) return b;
  return fail(
    FRONT.includes(h) || h.startsWith('ref:')
      ? `There is no ${h} in this paper.`
      : `There is no block ${h}. Handles change when their block changes: read the paper again.`,
  );
}
/** A heading by its handle, its number ("II", "II-A", "3.2") or words of its title. */
export function findHeading(list: Block[], want: string, num: Numbering): Block {
  const heads = list.filter((b) => b.kind === 'heading'),
    w = want.trim().replace(/^\[|\]$/g, ''),
    low = w
      .toLowerCase()
      .replace(/^(section|chapter|appendix)\s+/, '')
      .replace(/\.$/, '');
  const title = (b: Block) => toText(b.node, num, b.pos).toLowerCase();
  const by = [
    heads.filter((b) => b.handle === w),
    heads.filter((b) => (num.targets.get(b.node.attrs.id)?.num ?? '\0').toLowerCase() === low),
    heads.filter((b) => title(b) === low),
    heads.filter((b) => title(b).includes(low)),
  ].find((x) => x.length);
  if (!by)
    return fail(
      `No section “${want}”. Sections: ${heads.map((b) => `${b.num} ${toText(b.node, num, b.pos)}`.trim()).join('; ') || 'none'}`,
    );
  if (by.length > 1)
    fail(
      `“${want}” fits several sections: ${by.map((b) => `[${b.handle}] ${b.num} ${title(b)}`).join('; ')}. Use the handle.`,
    );
  return by[0];
}
export const inSection = (list: Block[], head: Block) =>
  list.filter((b) => b === head || b.under.includes(head.handle));
