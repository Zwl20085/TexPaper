import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { parseLatex } from '../latex/parse';
import { toLatex } from '../latex/export';
import { isBook, layoutOf, slim } from '../model/layout';
import { schema } from '../model/schema';
import { decideAll, tracked } from '../model/track';
import { hidden, textInto } from '../model/worddiff';
import { acceptedDoc } from './blocks';
import { fail } from './fail';

const N = schema.nodes;
const CODE = /\\begin\{(algorithm|algorithmic|tikzpicture|lstlisting|verbatim)/;
/** LaTeX from an agent, as blocks of the paper. */
export function parseBlocks(
  latex: string,
  doc: PMNode,
): { nodes: PMNode[]; bib: PMNode[]; notes: string[]; /** Labels that the LaTeX itself gives. */ labels: Set<string> } {
  const src = latex.replace(/\r\n?/g, '\n').replace(/^\s*\n|\s+$/g, '');
  if (!src.trim()) fail('The LaTeX is empty. Use "delete" to remove a block.');
  if (/\\documentclass|\\begin\{document\}/.test(src))
    fail('Give only the LaTeX of the blocks, without \\documentclass or \\begin{document}.');
  const bare = /(^|[^\\])%/m.exec(src);
  if (bare && !CODE.test(src))
    fail(
      'A bare % starts a comment in LaTeX and hides the rest of the line. Write \\% for a percent sign, and leave comments out.',
    );
  let d = 0;
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '{') d++;
    else if (src[i] === '}') d--;
    if (d < 0) break;
  }
  if (d) fail('The braces { } in this LaTeX do not match.');
  if (!CODE.test(src))
    for (const part of src.split(/\n\s*\n/)) {
      let dollars = 0;
      const n: Record<string, number> = {};
      for (let i = 0; i < part.length; i++)
        if (part[i] === '\\') {
          i++;
          n[part[i]] = (n[part[i]] ?? 0) + 1;
        } else if (part[i] === '$') dollars++;
      if (dollars % 2)
        fail('A $ in this LaTeX has no partner, so the text after it would become math. Write \\$ for a dollar sign.');
      if ((n['('] ?? 0) !== (n[')'] ?? 0) || (n['['] ?? 0) !== (n[']'] ?? 0))
        fail('\\( and \\), or \\[ and \\], do not match in this LaTeX.');
    }
  for (const m of src.matchAll(/\\begin\{(\w+\*?)\}/g))
    if (src.split(`\\begin{${m[1]}}`).length !== src.split(`\\end{${m[1]}}`).length)
      fail(`\\begin{${m[1]}} and \\end{${m[1]}} do not match.`);
  const head = isBook(doc) ? toLatex(doc).tex.split('\\begin{document}')[0] : '';
  const p = parseLatex(`${head}\\begin{document}\n\\maketitle\n${src}\n\\end{document}`);
  const nodes: PMNode[] = [],
    bib: PMNode[] = [];
  p.forEach((n, _o, i) => {
    if (i < 5) return;
    if (n.type === N.bibliography) n.forEach((b) => bib.push(b));
    else nodes.push(n);
  });
  if (!nodes.length || (nodes.length === 1 && nodes[0].type === N.paragraph && !nodes[0].content.size)) {
    nodes.length = 0;
    if (!bib.length) fail('Nothing in this LaTeX could be placed in the paper.');
  }
  const notes: string[] = [],
    raw = new Set<string>();
  for (const n of nodes) {
    const see = (x: PMNode) => {
      if (x.type === N.raw_inline || x.type === N.raw_block) raw.add(x.attrs.latex.slice(0, 60));
    };
    see(n);
    n.descendants(see);
  }
  if (raw.size)
    notes.push(
      `Kept as LaTeX code, because the editor has no object for it: ${[...raw].join(' ; ')}. Run "check" to see whether it compiles.`,
    );
  const labels = new Set([...src.matchAll(/\\label\s*\{([^}]*)\}/g)].map((m) => m[1])),
    kept = new Set<string>(),
    code: string[] = [];
  for (const n of nodes) {
    const see = (x: PMNode) => {
      if (x.attrs.id) kept.add(x.attrs.id);
      if (x.attrs.latex) code.push(x.attrs.latex);
    };
    see(n);
    n.descendants(see);
  }
  const lost = [...labels].filter((l) => !kept.has(l) && !code.some((c) => c.includes(`{${l}}`)));
  if (lost.length)
    notes.push(
      `Left out: \\label{${lost.join('}, \\label{')}}. A label belongs to a heading, a figure, a table or an equation with a number.`,
    );
  return { nodes, bib, notes, labels };
}
/** One line of text for a title, an abstract or a reference. */
export function parseInline(latex: string, doc: PMNode, what: string): Fragment {
  const s = latex
    .trim()
    .replace(/^\\begin\{(abstract|IEEEkeywords)\}([\s\S]*)\\end\{\1\}$/, '$2')
    .trim();
  if (!s) return Fragment.empty;
  const { nodes } = parseBlocks(s, doc);
  if (nodes.length !== 1 || nodes[0].type !== N.paragraph) fail(`The ${what} has to be a single paragraph of text.`);
  return nodes[0].content;
}

const seen = (n: PMNode) => {
  const o: { n: PMNode; at: number }[] = [];
  n.forEach((c, p) => {
    if (!hidden(c)) o.push({ n: c, at: p + 1 });
  });
  return o;
};
/** Whether two blocks have the same frame, so that only words and settings differ. */
function alike(a: PMNode, b: PMNode): boolean {
  if (a.type !== b.type) return false;
  if (a.isTextblock) return true;
  if (a.isLeaf) return a.eq(b);
  const x = seen(a),
    y = seen(b);
  return (
    x.length === y.length &&
    x.every((c, i) => alike(c.n, y[i].n)) &&
    (a.type !== N.figure ||
      JSON.stringify(a.attrs.images.map((i: { asset: string }) => i.asset)) ===
        JSON.stringify(b.attrs.images.map((i: { asset: string }) => i.asset)))
  );
}
let restyled = false;
function into(tr: Transaction, pos: number, now: PMNode, want: PMNode) {
  // From the back, so that places further up stay valid.
  if (now.isTextblock) textInto(tr, pos, now, want);
  else {
    const x = seen(now),
      y = seen(want);
    for (let i = x.length - 1; i >= 0; i--) into(tr, pos + x[i].at, x[i].n, y[i].n);
  }
  const { tc, ...rest } = now.attrs,
    { tc: _t, ...next } = want.attrs;
  if (JSON.stringify(rest) !== JSON.stringify(next) && tr.doc.nodeAt(pos)?.type === now.type) {
    tr.setNodeMarkup(pos, null, { ...next, ...(tc !== undefined ? { tc } : {}) });
    restyled = true;
  }
}

const plainTex = (d: PMNode) =>
  toLatex(acceptedDoc(d).doc)
    .tex.replace(/\\IEEEPARstart\{([^}]*)\}\{([^}]*)\}/g, '$1$2')
    .replace(/\\shortstart\{\}/g, '');
const settled = (d: PMNode, accept: boolean) => {
  let s = EditorState.create({ doc: d });
  decideAll(accept)(s, (t) => {
    s = s.apply(t);
  });
  return s.doc;
};
/** Applies a change, as a tracked one unless told otherwise, and makes sure that the paper reads as intended with it, and as before without it. */
export function change(
  doc: PMNode,
  f: (tr: Transaction, doc: PMNode) => void,
  track: boolean,
  exact: () => boolean = () => true,
): PMNode {
  const l = layoutOf(doc),
    setTrack = (d: PMNode, on: boolean) => {
      const s = EditorState.create({ doc: d });
      return s.apply(s.tr.setDocAttribute('layout', slim({ ...layoutOf(d), track: on })));
    };
  const s = setTrack(doc, track),
    tr = s.tr;
  f(tr, s.doc);
  if (!tr.docChanged) return doc;
  tr.doc.check();
  if (!track) return setTrack(tr.doc, l.track).doc;
  const plain = s.tr;
  f(plain, s.doc);
  const want = plain.doc,
    out = s.apply(tracked(tr, s)).doc;
  out.check();
  if (plainTex(out) !== plainTex(want))
    fail('This change could not be recorded as a tracked change. Make it in smaller steps, or without tracking.');
  if (exact() && plainTex(settled(out, false)) !== plainTex(settled(s.doc, false)))
    fail(
      'This change could not be recorded so that rejecting it brings the old text back. Make it in smaller steps, or without tracking.',
    );
  return setTrack(out, l.track).doc;
}
/** Every reference to a label, outside the block that holds it. */
const uses = (doc: PMNode, id: string, except: number) => {
  let k = 0;
  doc.descendants((n, p) => {
    if (p === except) return false;
    if (n.type === N.crossref && n.attrs.target === id) k++;
    return !n.isText;
  });
  return k;
};

/** Sections after the first appendix are appendices too. */
const inAppendix = (doc: PMNode, at: number, nodes: PMNode[]) => {
  let app = doc.nodeAt(at)?.attrs.style === 'appendix';
  doc.forEach((n, p) => {
    if (p < at && n.attrs.style === 'appendix') app = true;
  });
  return app
    ? nodes.map((n) =>
        n.type === N.heading && n.attrs.level === 1 && n.attrs.style === 'num'
          ? N.heading.create({ ...n.attrs, style: 'appendix' }, n.content)
          : n,
      )
    : nodes;
};

export interface EditOptions {
  track: boolean;
}
export function replaceBlock(
  doc: PMNode,
  pos: number,
  nodes: PMNode[],
  labels: Set<string>,
  o: EditOptions,
): { doc: PMNode; notes: string[] } {
  const now = doc.nodeAt(pos)!,
    notes: string[] = [];
  if (now.isTextblock && nodes.length !== 1 && now.type !== N.paragraph)
    fail('This block can only be replaced by a single one.');
  let list = inAppendix(doc, pos, nodes);
  const id = now.attrs.id as string | undefined,
    twin = id === undefined ? -1 : list.findIndex((n) => n.type === now.type);
  if (id && twin >= 0) {
    const got = list[twin].attrs.id as string;
    if (got !== id) {
      const made = !labels.has(got),
        k = uses(doc, id, pos);
      if (!made && k) fail(`Keep \\label{${id}}: ${k} cross-reference${k > 1 ? 's point' : ' points'} at it.`);
      if (made || !got)
        list = list.map((n, i) => (i === twin ? n.type.create({ ...n.attrs, id }, n.content, n.marks) : n));
    }
  } else if (id) {
    const k = uses(doc, id, pos);
    if (k) notes.push(`${k} cross-reference${k > 1 ? 's' : ''} to ${id} now point${k > 1 ? '' : 's'} at nothing.`);
  }
  // What the LaTeX of a block does not say is kept.
  if (list.length === 1 && alike(now, list[0])) {
    const want = list[0];
    restyled = false;
    const next = change(
      doc,
      (tr) => into(tr, pos, now, want),
      o.track,
      () => !restyled,
    );
    if (restyled && o.track)
      notes.push(
        'Changes of format, such as a level, a width or an alignment, are not recorded as tracked changes. The words are.',
      );
    return { doc: next, notes };
  }
  return {
    doc: change(
      doc,
      (tr) => {
        tr.replaceWith(pos, pos + now.nodeSize, list);
      },
      o.track,
    ),
    notes,
  };
}
export const setText = (doc: PMNode, pos: number, content: Fragment, o: EditOptions): PMNode => {
  const now = doc.nodeAt(pos)!;
  const want = now.type.create(now.attrs, content);
  return change(doc, (tr) => textInto(tr, pos, now, want), o.track);
};
export function insertBlocks(doc: PMNode, at: number, nodes: PMNode[], o: EditOptions): PMNode {
  const have = new Set<string>();
  doc.descendants((n) => {
    if (n.attrs.id && n.type !== N.bibitem) have.add(n.attrs.id);
    return !n.isTextblock;
  });
  for (const n of nodes)
    if (n.attrs.id && have.has(n.attrs.id)) fail(`\\label{${n.attrs.id}} is used already. Choose another one.`);
  const next = change(
    doc,
    (tr) => {
      tr.insert(at, inAppendix(doc, at, nodes));
    },
    o.track,
  );
  // The empty line that a new paper has for the first words makes room for them.
  const b = doc.resolve(at).nodeBefore;
  return b?.type === N.paragraph && !b.content.size && !b.attrs.tc
    ? change(
        next,
        (tr) => {
          tr.delete(at - b.nodeSize, at);
        },
        false,
      )
    : next;
}
export function removeBlocks(
  doc: PMNode,
  list: { pos: number; node: PMNode }[],
  o: EditOptions,
): { doc: PMNode; notes: string[] } {
  const notes: string[] = [];
  for (const b of list)
    if (b.node.attrs.id && b.node.type !== N.bibitem) {
      const k = uses(doc, b.node.attrs.id, b.pos);
      if (k)
        notes.push(
          `${k} cross-reference${k > 1 ? 's' : ''} to ${b.node.attrs.id} now point${k > 1 ? '' : 's'} at nothing.`,
        );
    }
  let next = doc;
  for (const b of [...list].sort((a, b) => b.pos - a.pos))
    next = change(
      next,
      (tr, d) => {
        const end = b.pos + b.node.nodeSize;
        let blocks = 0;
        d.forEach((_n, _p, i) => {
          if (i >= 5 && d.child(i).type !== N.bibliography && d.child(i).type !== N.biography) blocks++;
        });
        if (blocks === 1 && b.node.type !== N.bibitem && b.node.type !== N.biography)
          tr.replaceWith(b.pos, end, N.paragraph.create());
        else tr.delete(b.pos, end);
      },
      o.track,
    );
  return { doc: next, notes };
}
export function addReferences(doc: PMNode, items: PMNode[]): PMNode {
  let at = 0;
  doc.forEach((n, p) => {
    if (n.type === N.bibliography) at = p + n.nodeSize - 1;
  });
  return change(
    doc,
    (tr) => {
      tr.insert(at, items);
    },
    false,
  );
}
export const setAttrs = (doc: PMNode, attrs: Record<string, unknown>): PMNode =>
  change(
    doc,
    (tr) => {
      for (const [k, v] of Object.entries(attrs)) tr.setDocAttribute(k, v);
    },
    false,
  );
