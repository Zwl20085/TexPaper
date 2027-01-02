import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { EditorState } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import { writeWhole } from '../../desktop/files.js';
import { abbreviations, lengths, links, writing } from '../editor/assist';
import { Assets } from '../files/assets';
import { cellFor, perRow } from '../model/figures';
import { formatEntry, parseBibtex, parseRis, type BibEntry } from '../import/bibtex';
import { blankBook } from '../model/book';
import { texError, texLost, texOverfull, texTall } from '../pages/engine';
import { checkPaper, headerName, journalLayout, journalOf, journalPaper, JOURNALS } from '../model/journals';
import { toLatex } from '../latex/export';
import { isBook, layoutOf } from '../model/layout';
import { computeNumbering } from '../model/numbering';
import { blankDoc, newId, schema } from '../model/schema';
import { toZip, usedAssets } from '../files/storage';
import { changes, settle } from '../model/track';
import { blocksOf, findHeading, inSection, pick, toText, type Block } from './blocks';
import {
  addReferences,
  change,
  insertBlocks,
  parseBlocks,
  parseInline,
  removeBlocks,
  replaceBlock,
  setAttrs,
  setText,
} from './edit';
import { setAuthor } from './env';
import { fail } from './fail';
import { addPicture, openPaper, savePaperFile, writeOut, type Paper } from './file';
import { projectFile, wordFile } from './host';
import { locked } from '../../desktop/lock.js';
import { pagesOf, typeset } from './tex';

type Kind = 'string' | 'boolean' | 'number' | 'strings';
interface Param {
  type: Kind;
  about: string;
  need?: boolean;
  one?: string[];
  /** Written without its name on the command line. */ bare?: boolean;
}
export interface Op {
  name: string;
  about: string;
  params: Record<string, Param>;
  /** Changes a file. */ writes?: boolean;
  run(a: Args, who: string): Promise<string>;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;

const FILE: Param = {
  type: 'string',
  about: 'Path of the paper (.texpaper; .tex and .zip can be read too)',
  need: true,
  bare: true,
};
const EDIT: Record<string, Param> = {
  track: {
    type: 'boolean',
    about: 'Record the change as a tracked change that the author can accept or reject. On unless set to false',
  },
  author: { type: 'string', about: 'Name shown on the tracked change' },
};
const N = schema.nodes,
  JIDS = JOURNALS.map((j) => j.id);
const tracking = (a: Args) => a.track !== false,
  plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const line = (b: Block) =>
  `[${b.handle}] ${b.kind}${b.num ? ` ${b.num}` : ''}${b.changed ? ' (has tracked changes)' : ''}${b.node.isTextblock && b.node.attrs.tc?.kind === 'del' && b.latex ? ' (its end is struck: accepted, it joins the next paragraph)' : ''}`;
const show = (b: Block, format: string, doc: PMNode) =>
  `${line(b)}\n${format === 'text' ? toText(b.node, computeNumbering(doc), b.pos) : b.latex || '(empty)'}`;
/** The blocks that are not in the old paper, or read differently now. */
function fresh(old: PMNode, doc: PMNode): string {
  const was = new Map(blocksOf(old).map((b) => [b.handle, b.latex + b.changed]));
  const l = blocksOf(doc).filter((b) => was.get(b.handle) !== b.latex + b.changed);
  return l.length
    ? `\n\nNow reads:\n${l
        .slice(0, 12)
        .map((b) => show(b, 'latex', doc))
        .join('\n\n')}${l.length > 12 ? `\n\n… and ${l.length - 12} more` : ''}`
    : '';
}
async function edit(
  a: Args,
  who: string,
  f: (
    p: Paper,
  ) => Promise<{ doc: PMNode; said: string; notes?: string[] }> | { doc: PMNode; said: string; notes?: string[] },
): Promise<string> {
  return locked(a.file, async () => {
    setAuthor(a.author || who);
    const p = await openPaper(a.file);
    if (!p.own) fail('Changes need a .texpaper file. Make one with "import" first.');
    const r = await f(p);
    if (r.doc.eq(p.doc)) return 'Nothing changed: the paper reads like this already.';
    const old = p.doc;
    await savePaperFile(p, r.doc);
    return `${r.said}${r.notes?.length ? `\nNote: ${r.notes.join('\nNote: ')}` : ''}${fresh(old, r.doc)}`;
  }).catch((e) =>
    (e as { code?: string }).code === 'LOCKED' ? fail(`Not written: ${(e as Error).message}.`) : Promise.reject(e),
  );
}
const sourceText = async (v: string | undefined, file: string | undefined, what: string): Promise<string> => {
  if (v) return v;
  if (!file) return fail(`Give ${what}.`);
  return readFile(file, 'utf8').catch(() => fail(`There is no file ${file}`));
};
/** Where a block goes: next to another one, or at the end of a section. */
function place(doc: PMNode, a: Args): number {
  const list = blocksOf(doc),
    given = [a.after, a.before, a.section].filter(Boolean).length;
  if (given > 1) fail('Give only one of after, before and section.');
  const body = (b: Block) => {
    if (
      doc.resolve(b.pos).depth ||
      b.kind === 'biography' ||
      ['title', 'authors', 'thanks', 'abstract', 'keywords'].includes(b.kind)
    )
      fail(`Blocks go into the text, not next to “${b.handle}”.`);
    return b;
  };
  if (a.before) return body(pick(list, a.before)).pos;
  const end = (b: Block) => b.pos + b.node.nodeSize;
  if (a.after) return end(body(pick(list, a.after)));
  if (a.section) return end(inSection(list, findHeading(list, a.section, computeNumbering(doc))).at(-1)!);
  let at = 0;
  doc.forEach((n, p, i) => {
    if (i >= 5 && n.type !== N.bibliography && n.type !== N.biography && (n.type !== N.paragraph || n.content.size))
      at = p + n.nodeSize;
  });
  if (at) return at;
  doc.forEach((_n, p, i) => {
    if (i === 5) at = p;
  });
  return at;
}
/** Which block a position in the paper belongs to. */
const blockAt = (list: Block[], pos: number) => list.findLast((b) => b.pos <= pos && pos < b.pos + b.node.nodeSize);
const isFile = (p: string) =>
  stat(p).then(
    (s) => s.isFile(),
    () => false,
  );

async function build(p: Paper, doc = p.doc) {
  const t = toLatex(doc, { final: layoutOf(doc).markup === 'final' }),
    r = await typeset(t.tex, p.assets, usedAssets(doc)),
    list = blocksOf(doc),
    err = texError(r.log);
  const at = (l: number) => {
    let pos = -1;
    for (const [n, x] of t.lines) if (n <= l) pos = x;
    const b = pos >= 0 ? (blockAt(list, pos) ?? list.find((x) => x.pos >= pos)) : undefined;
    return b ? ` in [${b.handle}] ${b.kind}${b.num ? ` ${b.num}` : ''}` : '';
  };
  const wide = texOverfull(r.log),
    tall = texTall(r.log),
    lost = texLost(r.log),
    problems: string[] = [];
  const cmd =
    err && /Undefined control sequence/.test(err.message)
      ? /\n(?:<argument>|l\.\d+)[^\n]*?(\\[a-zA-Z@]+)\s*\n/.exec(
          r.log.slice(r.log.indexOf('Undefined control sequence')),
        )?.[1]
      : '';
  if (err) problems.push(`LaTeX error${at(err.line)}: ${cmd ? `Unknown command ${cmd}` : err.message}`);
  else if (!r.pdf) problems.push('LaTeX could not build this version.');
  if (!err) {
    if (tall) problems.push(`A float is ${Math.round(tall.pt)} pt too tall for the page${at(tall.line)}`);
    if (wide) problems.push(`Too wide for its column by ${Math.round(wide.pt)} pt${at(wide.line)}`);
    if (lost.length) problems.push(`Points at something that is not in the paper: ${lost.join(', ')}`);
  }
  if (t.unsupported.length) problems.push(`Not available in the PDF font: ${t.unsupported.join(' ')}`);
  if (p.missing.length) problems.push(`Missing pictures: ${p.missing.join(', ')}`);
  return { pdf: r.pdf, bad: !!err || !r.pdf, pages: pagesOf(r.log), problems };
}

export const OPS: Op[] = [
  {
    name: 'outline',
    about:
      'Overview of a paper: title, journal, sections with their handles and word counts, and how many figures, tables, equations, references and tracked changes it has. Start here.',
    params: { file: FILE },
    async run(a) {
      const p = await openPaper(a.file),
        d = p.doc,
        num = computeNumbering(d),
        list = blocksOf(d, num),
        len = lengths(d),
        j = journalOf(d),
        of = (k: string) => list.filter((b) => b.kind === k).length,
        ch = changes(d);
      const heads = list
        .filter((b) => b.kind === 'heading')
        .map((b) => {
          const w = len.parts.find((x) => x.pos === b.pos);
          return `${'  '.repeat(Math.max(0, b.under.length))}[${b.handle}] ${b.num ? `${b.num} ` : ''}${toText(b.node, num, b.pos)}${w ? ` (${plural(w.words, 'word')})` : ''}`;
        });
      const floats = list
        .filter((b) => ['figure', 'table'].includes(b.kind))
        .map(
          (b) =>
            `[${b.handle}] ${b.num}: ${toText(b.node.child(0), num, b.pos).replace(/\s+/g, ' ').slice(0, 100) || '(no caption)'} (\\label{${b.node.attrs.id}})`,
        );
      return [
        `Title: ${toText(d.child(0), num, 0) || '(none)'}`,
        `File: ${p.path}`,
        isBook(d)
          ? 'Format: book, Wiley-IEEE Press'
          : `Journal: ${j?.name ?? `none chosen (page header: ${d.attrs.journal})`}`,
        `Length: ${plural(len.total, 'word')}; ${plural(of('figure'), 'figure')}, ${plural(of('table'), 'table')}, ${plural(of('equation'), 'equation')}, ${plural(of('reference'), 'reference')}`,
        `Tracked changes: ${ch.length ? `${ch.length}, by ${[...new Set(ch.map((c) => c.author))].join(', ')}` : 'none'}`,
        p.missing.length && `Missing pictures: ${p.missing.join(', ')}`,
        '',
        'Front: [title] [authors] [thanks] [abstract] [keywords]',
        'Sections:',
        ...heads,
        ...(floats.length ? ['', 'Figures and tables:', ...floats] : []),
      ]
        .filter((x) => typeof x === 'string')
        .join('\n');
    },
  },
  {
    name: 'read',
    about:
      'Read a paper, or one section or block of it. Every block has a handle in [brackets], which the editing commands take. LaTeX shows what an edit has to give back; text shows it as printed, with figure and citation numbers. Tracked changes are shown as accepted.',
    params: {
      file: FILE,
      section: { type: 'string', about: 'Only this section: its handle, number such as "II-A", or title' },
      block: { type: 'strings', about: 'Only these blocks, by handle (also title, abstract, ref:key)' },
      format: { type: 'string', one: ['latex', 'text'], about: 'latex (default) or text' },
      from: { type: 'string', about: 'Go on from this handle, when an earlier read was cut' },
      max: { type: 'number', about: 'Most characters to return. Default 60000' },
    },
    async run(a) {
      const p = await openPaper(a.file),
        num = computeNumbering(p.doc),
        all = blocksOf(p.doc, num),
        fmt = a.format ?? 'latex';
      let list = a.block?.length
        ? (a.block as string[]).map((h) => pick(all, h))
        : a.section
          ? inSection(all, findHeading(all, a.section, num))
          : all;
      if (a.from) {
        const b = pick(all, a.from),
          i = list.indexOf(b);
        if (i < 0) fail(`${a.from} is not in this part of the paper.`);
        list = list.slice(i);
      }
      const out: string[] = [];
      let size = 0;
      const max = a.max || 60000;
      for (const b of list) {
        const s = `${line(b)}\n${fmt === 'text' ? toText(b.node, num, b.pos) || '(empty)' : b.latex || '(empty)'}`;
        if (out.length && size + s.length > max) {
          out.push(`… cut here. Read on with from=${b.handle}, or read one section at a time.`);
          break;
        }
        out.push(s);
        size += s.length;
      }
      return out.join('\n\n');
    },
  },
  {
    name: 'search',
    about:
      'Find words in a paper, in its text and its LaTeX. Gives the handle of each block with the words around the match.',
    params: {
      file: FILE,
      query: { type: 'string', about: 'What to look for. Upper and lower case are the same', need: true, bare: true },
      regex: { type: 'boolean', about: 'The query is a regular expression' },
    },
    async run(a) {
      const p = await openPaper(a.file),
        num = computeNumbering(p.doc);
      let re: RegExp;
      try {
        re = new RegExp(
          a.regex ? a.query : a.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'),
          'giu',
        );
      } catch (e) {
        return fail(`The regular expression is not valid: ${(e as Error).message}`);
      }
      const out: string[] = [];
      for (const b of blocksOf(p.doc, num)) {
        const text = toText(b.node, num, b.pos),
          t = text.search(re) >= 0 ? text : b.latex,
          hits = [...t.matchAll(re)].filter((m) => m[0]);
        if (hits.length)
          out.push(
            `${line(b)}\n${hits
              .slice(0, 3)
              .map((m) => `  …${t.slice(Math.max(0, m.index - 50), m.index + m[0].length + 50).replace(/\s+/g, ' ')}…`)
              .join('\n')}${hits.length > 3 ? `\n  and ${hits.length - 3} more here` : ''}`,
          );
      }
      return out.length ? `${plural(out.length, 'block')} found\n\n${out.slice(0, 60).join('\n')}` : 'Nothing found.';
    },
  },
  {
    name: 'replace',
    writes: true,
    about:
      'Change some words: finds the exact text in the LaTeX of the paper and puts other text there. The best way for small corrections. The text has to occur once, unless all is set or a block is named.',
    params: {
      file: FILE,
      find: {
        type: 'string',
        about: 'Exact LaTeX to find, as "read" shows it. It has to lie within one block',
        need: true,
      },
      with: { type: 'string', about: 'LaTeX to put there. Empty removes the words', need: true },
      block: { type: 'string', about: 'Look only in this block' },
      all: { type: 'boolean', about: 'Change every place' },
      ...EDIT,
    },
    run: (a, who) =>
      edit(a, who, (p) => {
        if (!a.find) fail('Say what to find.');
        let doc = p.doc,
          count = 0;
        const notes: string[] = [];
        const list = blocksOf(doc).filter((b) => b.kind !== 'reference'),
          look = a.block ? [pick(list, a.block)] : list,
          hits = look.map((b) => ({ b, k: b.latex.split(a.find).length - 1 })).filter((x) => x.k),
          sum = hits.reduce((n, x) => n + x.k, 0);
        if (!sum)
          fail(
            `This text is not in the ${a.block ? 'block' : 'paper'}. It has to match the LaTeX that "read" shows, letter by letter, and lie within one block.`,
          );
        if (sum > 1 && !a.all)
          fail(
            `This text is there ${sum} times, in ${hits
              .slice(0, 8)
              .map((x) => `[${x.b.handle}]`)
              .join(', ')}. Give more words, name the block, or set all.`,
          );
        // From the end, so that the places before stay where they are.
        for (const { b, k } of hits.reverse()) {
          const r = put(doc, b, b.latex.split(a.find).join(a.with ?? ''), tracking(a));
          doc = r.doc;
          notes.push(...r.notes);
          count += k;
        }
        return {
          doc,
          said: `Changed ${plural(count, 'place')}${tracking(a) ? ', as tracked changes' : ''}.`,
          notes: [...new Set(notes)],
        };
      }),
  },
  {
    name: 'edit',
    writes: true,
    about:
      'Replace one block by new LaTeX, also by several blocks. Give the whole block back. Only the words that differ are recorded as changed. For the title, abstract, keywords or a reference, give its text.',
    params: {
      file: FILE,
      block: {
        type: 'string',
        about: 'Handle of the block, or title, authors, abstract, keywords, ref:key',
        need: true,
        bare: true,
      },
      latex: {
        type: 'string',
        about: 'The new LaTeX. On the command line, - reads it from standard input',
        need: true,
      },
      ...EDIT,
    },
    run: (a, who) =>
      edit(a, who, (p) => {
        const b = pick(blocksOf(p.doc), a.block),
          r = put(p.doc, b, a.latex, tracking(a));
        return { ...r, said: `Changed [${b.handle}]${tracking(a) ? ', as a tracked change' : ''}.` };
      }),
  },
  {
    name: 'insert',
    writes: true,
    about:
      'Add new text as LaTeX: paragraphs separated by an empty line, \\section, equations, lists, tables. Goes after or before a block, at the end of a section, or at the end of the paper. Cite with \\cite{key} and point at things with Fig.~\\ref{label}.',
    params: {
      file: FILE,
      latex: {
        type: 'string',
        about: 'The LaTeX to add. On the command line, - reads it from standard input',
        need: true,
      },
      after: { type: 'string', about: 'Handle of the block it goes after' },
      before: { type: 'string', about: 'Handle of the block it goes before' },
      section: { type: 'string', about: 'Goes at the end of this section' },
      ...EDIT,
    },
    run: (a, who) =>
      edit(a, who, (p) => {
        const { nodes, bib, notes } = parseBlocks(a.latex, p.doc);
        if (bib.length) fail('Add references with "add_references".');
        if (nodes.some((n) => n.type === N.figure))
          fail('Add a figure with "add_figure", which also takes its picture.');
        return {
          doc: insertBlocks(p.doc, place(p.doc, a), nodes, { track: tracking(a) }),
          said: `Added ${plural(nodes.length, 'block')}${tracking(a) ? ', as a tracked change' : ''}.`,
          notes: [...notes, ...unknown(p.doc, nodes)],
        };
      }),
  },
  {
    name: 'delete',
    writes: true,
    about:
      'Remove blocks or references. A tracked removal stays visible as struck text until the author accepts it. References go at once.',
    params: {
      file: FILE,
      block: { type: 'strings', about: 'Handles of the blocks, or ref:key', need: true, bare: true },
      ...EDIT,
    },
    run: (a, who) =>
      edit(a, who, (p) => {
        const list = blocksOf(p.doc),
          l = (a.block as string[]).map((h) => pick(list, h));
        for (const b of l)
          if (['title', 'authors', 'thanks', 'abstract', 'keywords'].includes(b.kind))
            fail(`The ${b.kind} cannot be removed. Give it an empty text with "edit".`);
        let cited = 0;
        for (const b of l)
          if (b.kind === 'reference')
            p.doc.descendants((n) => {
              if (n.type === N.citation && n.attrs.ids.includes(b.node.attrs.id)) cited++;
            });
        if (cited)
          fail(
            `A reference that is cited cannot be removed. It is cited ${plural(cited, 'time')}: change those places first.`,
          );
        const refs = l.filter((b) => b.kind === 'reference'),
          rest = l.filter((b) => b.kind !== 'reference');
        let r = refs.length ? removeBlocks(p.doc, refs, { track: false }) : { doc: p.doc, notes: [] as string[] };
        if (rest.length) r = removeBlocks(r.doc, rest, { track: tracking(a) });
        return {
          ...r,
          said: `Removed ${plural(l.length, 'block')}${rest.length && tracking(a) ? ', as a tracked change' : ''}.`,
        };
      }),
  },
  {
    name: 'add_references',
    writes: true,
    about:
      'Add references from BibTeX or RIS. They are set in IEEE style. Returns the keys to use in \\cite{key}. A key that exists already is left as it is.',
    params: {
      file: FILE,
      bibtex: { type: 'string', about: 'BibTeX or RIS entries. On the command line, - reads them from standard input' },
      from: { type: 'string', about: 'Path of a .bib or .ris file, instead of bibtex' },
    },
    run: (a, who) =>
      edit(a, who, async (p) => {
        const src = await sourceText(a.bibtex, a.from, 'bibtex or from'),
          cut = cutOff(src);
        if (cut) fail(`The entry ${cut} is cut off or its braces do not match. Nothing was added.`);
        const found = parseBibtex(src),
          items = (found.length ? found : parseRis(src)).map(formatEntry);
        if (!items.length) fail('No BibTeX or RIS entry was found.');
        const have = new Set(
            blocksOf(p.doc)
              .filter((b) => b.kind === 'reference')
              .map((b) => b.node.attrs.id),
          ),
          add = items.filter((n) => !have.has(n.attrs.id) && have.add(n.attrs.id));
        const old = items.length - add.length;
        if (!add.length) fail(`All of these are in the paper already: ${items.map((n) => n.attrs.id).join(', ')}`);
        return {
          doc: addReferences(p.doc, add),
          said: `Added ${plural(add.length, 'reference')}: ${add.map((n) => `\\cite{${n.attrs.id}}`).join(', ')}.`,
          notes: [
            ...thin(found, new Set(add.map((n) => n.attrs.id))),
            ...(old ? [`${old} left out, because the key is in the paper already.`] : []),
          ],
        };
      }),
  },
  {
    name: 'add_figure',
    writes: true,
    about: 'Add a figure from picture files: PNG, JPG, PDF, SVG, EMF, WMF or TIFF. Several files make subfigures.',
    params: {
      file: FILE,
      picture: { type: 'strings', about: 'Paths of the pictures', need: true, bare: true },
      caption: { type: 'string', about: 'Caption, as LaTeX', need: true },
      label: { type: 'string', about: 'Label for \\ref, such as fig:setup' },
      wide: { type: 'boolean', about: 'Span both columns' },
      sub: { type: 'strings', about: 'Captions of the single pictures, in their order: (a), (b), …' },
      columns: { type: 'number', about: 'Pictures in a row, 2 without it. They then stand in cells of equal height' },
      frame: { type: 'boolean', about: 'With columns: a thin line around every cell' },
      after: { type: 'string', about: 'Handle of the block it goes after' },
      before: { type: 'string', about: 'Handle of the block it goes before' },
      section: { type: 'string', about: 'Goes at the end of this section' },
      ...EDIT,
    },
    run: (a, who) =>
      edit(a, who, async (p) => {
        const sub = (a.sub ?? []) as string[],
          many = a.picture.length > 1,
          cols = Math.min(Math.round(a.columns ?? 0), a.picture.length);
        if (a.picture.length > 26) fail('A figure has room for 26 pictures, (a) to (z).');
        if (sub.length > a.picture.length) fail('There are more captions than pictures.');
        if (a.label && !/^[\w:.-]+$/.test(a.label)) fail('A label holds only letters, digits and : . _ -');
        const at = place(p.doc, a),
          images = [];
        for (const f of a.picture as string[])
          images.push({
            asset: await addPicture(p.assets, f),
            width: many ? perRow(cols || 2) : 1,
            sub: sub[images.length] ?? '',
          });
        const shape = (x: string) => {
          const d = p.assets.get(x);
          return d ? d.w / d.h : 1;
        };
        const n = N.figure.create(
          {
            id: a.label || newId('fig'),
            wide: !!a.wide,
            images,
            ...(many && cols ? { cell: cellFor(images, shape), frame: !!a.frame } : {}),
          },
          N.caption.create(null, parseInline(a.caption, p.doc, 'caption')),
        );
        return {
          doc: insertBlocks(p.doc, at, [n], { track: tracking(a) }),
          said: `Added a figure. Point at it with Fig.~\\ref{${n.attrs.id}}.`,
        };
      }),
  },
  {
    name: 'setup',
    writes: true,
    about: 'Page setup: the journal, the page header and the paper size. Not recorded as a tracked change.',
    params: {
      file: FILE,
      journal: { type: 'string', one: JIDS, about: 'Journal whose page style and checks to use' },
      header: { type: 'string', about: 'Journal name in the page header' },
      issue: { type: 'string', about: 'Volume line, such as VOL. 41, NO. 3, MARCH 2026' },
      running: { type: 'string', about: 'Header on odd pages, such as LI et al.: SHORT TITLE' },
      paper: { type: 'string', one: ['letter', 'a4'], about: 'Paper size' },
    },
    run: (a, who) =>
      edit(a, who, (p) => {
        if (a.journal && isBook(p.doc))
          fail('This is a book. Turn it into a paper in the app, under Layout > Journal.');
        const j = JOURNALS.find((x) => x.id === a.journal),
          l = j ? journalLayout(layoutOf(p.doc), j) : p.doc.attrs.layout,
          at: Record<string, unknown> = { layout: a.paper ? { ...l, paper: a.paper } : l };
        if (j) at.journal = headerName(j);
        for (const [k, v] of [
          ['journal', a.header],
          ['issue', a.issue],
          ['running', a.running],
        ])
          if (v !== undefined) at[k] = v;
        return { doc: setAttrs(p.doc, at), said: 'Page setup changed.', notes: j?.notes };
      }),
  },
  {
    name: 'changes',
    about: 'List the tracked changes: who inserted or deleted what, and in which block.',
    params: { file: FILE, author: { type: 'string', about: 'Only by this person' } },
    async run(a) {
      const p = await openPaper(a.file),
        list = blocksOf(p.doc),
        l = changes(p.doc)
          .map((c, i) => ({ ...c, no: i + 1 }))
          .filter((c) => !a.author || c.author === a.author);
      if (!l.length) return 'No tracked changes.';
      return `${plural(l.length, 'tracked change')}\n${l
        .map((c) => {
          const b = blockAt(list, c.from),
            t = c.text.replace(/\s+/g, ' ').trim();
          return `${c.no}. ${c.author} ${c.kind === 'ins' ? 'inserted' : 'deleted'} ${c.what && !t.replace(/¶/g, '') ? `a ${c.what}` : `“${t.length > 200 ? `${t.slice(0, 200)}…` : t}”`}${b ? ` in [${b.handle}]` : ''}, ${c.date}`;
        })
        .join('\n')}`;
    },
  },
  {
    name: 'resolve_changes',
    writes: true,
    about:
      'Accept or reject tracked changes: all of them, those of one author, or single ones by their number in "changes". Accepting is normally up to the author of the paper, so do it only when asked to.',
    params: {
      file: FILE,
      action: { type: 'string', one: ['accept', 'reject'], about: 'accept or reject', need: true, bare: true },
      author: { type: 'string', about: 'Only the changes of this person' },
      number: { type: 'strings', about: 'Only the changes with these numbers' },
    },
    run: (a, who) =>
      edit({ ...a, author: '' }, who, (p) => {
        const nos = a.number?.length ? new Set((a.number as string[]).map(Number)) : null,
          all = changes(p.doc),
          l = all.filter((c, i) => (!a.author || c.author === a.author) && (!nos || nos.has(i + 1)));
        if (!l.length) fail('No tracked change fits.');
        const yes = a.action === 'accept';
        let s = EditorState.create({ doc: p.doc });
        if (!nos && !a.author) s = s.apply(settle(s, 0, s.doc.content.size, yes, true));
        else for (const c of l.reverse()) s = s.apply(settle(s, c.from, c.to, yes));
        return { doc: s.doc, said: `${yes ? 'Accepted' : 'Rejected'} ${plural(l.length, 'change')}.` };
      }),
  },
  {
    name: 'check',
    about:
      'Look for problems: whether LaTeX builds it and how many pages it has, the rules of the journal, references that are never cited, figures that are never mentioned, abbreviations that are not explained, and points of style. Run it after editing.',
    params: { file: FILE },
    async run(a) {
      const p = await openPaper(a.file),
        d = p.doc,
        b = await build(p),
        list = blocksOf(d),
        out = [
          'LaTeX:',
          ...(b.problems.length
            ? b.problems.map((x) => `- ${x}`)
            : [`- builds without problems, ${plural(b.pages, 'page')}`]),
        ];
      if (b.problems.length && b.pages) out.push(`- ${plural(b.pages, 'page')}`);
      if (!isBook(d)) {
        const c = checkPaper(d, b.pages);
        out.push(
          '',
          `${journalOf(d)?.name ?? 'General IEEE rules'}:`,
          ...c.map((x) => `- ${x.ok ? 'ok' : 'TO DO'}: ${x.text}`),
        );
      }
      for (const r of [links(d), abbreviations(d), writing(d)]) {
        out.push(
          '',
          `${r.title}:`,
          ...(r.hits.length
            ? r.hits.slice(0, 40).map((h) => {
                const x = blockAt(list, h.from);
                return `- ${h.note}${x ? ` [${x.handle}]` : ''}: ${h.text.replace(/\s+/g, ' ')}`;
              })
            : [`- ${r.none}`]),
        );
        if (r.hits.length > 40) out.push(`- and ${r.hits.length - 40} more`);
      }
      return out.join('\n');
    },
  },
  {
    name: 'export',
    writes: true,
    about:
      'Write the paper as PDF, Word, LaTeX project or plain text. The ending of the output file decides: .pdf, .docx, .zip, .tex or .txt.',
    params: {
      file: FILE,
      to: { type: 'string', about: 'Path of the file to write', need: true, bare: true },
      overwrite: { type: 'boolean', about: 'Replace the file if it exists' },
    },
    async run(a) {
      const to = path.resolve(a.to),
        ext = path.extname(to).toLowerCase();
      if (to === path.resolve(a.file)) fail('This would replace the paper itself. Choose another name.');
      if (!['.pdf', '.docx', '.zip', '.tex', '.txt'].includes(ext))
        fail('The output has to end in .pdf, .docx, .zip, .tex or .txt.');
      if (!a.overwrite && (await isFile(to))) fail(`${to} exists already. Set overwrite, or choose another name.`);
      const p = await openPaper(a.file),
        zip = async (voice = true) => new Uint8Array(await (await toZip(p.doc, p.assets, voice)).arrayBuffer());
      let data: Uint8Array | string,
        notes: string[] = [];
      if (ext === '.pdf') {
        const b = await build(p);
        if (b.bad) return fail(`No PDF was written. ${b.problems.join('; ')}`);
        data = b.pdf!;
        notes = [plural(b.pages, 'page'), ...b.problems];
      } else if (ext === '.docx') {
        if (p.missing.length) notes.push(`Missing pictures: ${p.missing.join(', ')}`);
        const r = await wordFile(await zip());
        data = r.data;
        notes.push(...r.warnings);
      } else if (ext === '.zip') {
        if (p.missing.length) fail(`These pictures could not be read: ${p.missing.join(', ')}`);
        data = await zip(false);
      } else if (ext === '.tex') data = toLatex(p.doc).tex;
      else {
        const num = computeNumbering(p.doc);
        data =
          blocksOf(p.doc, num)
            .map((b) => `${b.num ? `${b.num} ` : ''}${toText(b.node, num, b.pos)}`.trim())
            .filter(Boolean)
            .join('\n\n') + '\n';
      }
      await writeOut(to, data);
      return `Wrote ${to}${notes.length ? `\n- ${notes.join('\n- ')}` : ''}`;
    },
  },
  {
    name: 'new',
    writes: true,
    about: 'Make a new, empty paper for a journal, or a book.',
    params: {
      file: { ...FILE, about: 'Path of the .texpaper file to make' },
      journal: {
        type: 'string',
        one: [...JIDS, 'book', 'none'],
        about: 'Journal, or book for a Wiley-IEEE Press book',
      },
      title: { type: 'string', about: 'Title' },
    },
    async run(a) {
      const j = JOURNALS.find((x) => x.id === a.journal);
      let doc = a.journal === 'book' ? blankBook() : j ? journalPaper(j) : blankDoc();
      if (a.title) doc = setText(doc, 0, parseInline(a.title, doc, 'title'), { track: false });
      const p: Paper = { path: '', name: '', doc, assets: new Assets(), disk: '', missing: [], own: true };
      await savePaperFile(p, doc, path.resolve(a.file));
      return `Made ${path.resolve(a.file)}\n\n${blocksOf(doc)
        .map((b) => show(b, 'latex', doc))
        .join('\n\n')}`;
    },
  },
  {
    name: 'import',
    writes: true,
    about: 'Turn a LaTeX paper (.tex, or a .zip of the project with its figures) into a .texpaper file.',
    params: {
      file: { ...FILE, about: 'Path of the .tex or .zip file' },
      to: { type: 'string', about: 'Path of the .texpaper file to make', need: true, bare: true },
    },
    async run(a) {
      let p = await openPaper(a.file);
      const to = path.resolve(a.to),
        left = p.missing;
      if (left.length && /\.zip$/i.test(p.path)) {
        const r = await projectFile(new Uint8Array(await readFile(p.path)), path.basename(p.path));
        const { mkdtemp, rm } = await import('node:fs/promises'),
          os = await import('node:os'),
          dir = await mkdtemp(path.join(os.tmpdir(), 'texpaper-'));
        try {
          await writeWhole(path.join(dir, 'p.texpaper'), r.data);
          p = await openPaper(path.join(dir, 'p.texpaper'));
          p.missing = r.missing;
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
      p.own = false;
      await savePaperFile(p, p.doc, to);
      return `Made ${to}${p.missing.length ? `\nNote: these pictures were not found: ${p.missing.join(', ')}` : ''}`;
    },
  },
];

/** Puts new LaTeX in the place of a block, whatever kind it is. */
function put(doc: PMNode, b: Block, latex: string, track: boolean): { doc: PMNode; notes: string[] } {
  if (b.kind === 'thanks') {
    const paras = latex
        .split(/\n\s*\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => N.paragraph.create(null, parseInline(s, doc, 'footnote'))),
      want = N.thanks.create(null, paras.length ? paras : [N.paragraph.create()]);
    return {
      doc: change(
        doc,
        (tr) => {
          tr.replaceWith(b.pos, b.pos + b.node.nodeSize, want);
        },
        false,
      ),
      notes: track ? ['The first-page footnote is not recorded as a tracked change.'] : [],
    };
  }
  if (['title', 'authors', 'abstract', 'keywords', 'reference'].includes(b.kind)) {
    const c = parseInline(latex, doc, b.kind);
    return { doc: setText(doc, b.pos, c, { track }), notes: [] };
  }
  if (b.kind === 'biography') fail('Biographies are changed in the app.');
  if (!latex.trim()) return removeBlocks(doc, [b], { track });
  const { nodes, bib, notes, labels } = parseBlocks(latex, doc);
  if (bib.length) fail('Add references with "add_references".');
  const pics = new Set([...usedAssets(doc)]),
    extra = new Set<string>();
  for (const n of nodes)
    if (n.type === N.figure) for (const i of n.attrs.images) if (i.asset && !pics.has(i.asset)) extra.add(i.asset);
  if (extra.size) fail(`The paper has no picture ${[...extra].join(', ')}. Add it with "add_figure".`);
  const r = replaceBlock(doc, b.pos, nodes, labels, { track });
  return { doc: r.doc, notes: [...notes, ...r.notes, ...unknown(r.doc, nodes)] };
}
/** The first BibTeX entry that does not end, by its key. */
function cutOff(src: string): string {
  const starts = [...src.matchAll(/^[ \t]*@(\w+)\s*([{(])\s*([^\s,={}()]*)/gm)].filter(
    (m) => !/^(comment|preamble)$/i.test(m[1]),
  );
  return (
    starts.find((m, k) => {
      const end = starts[k + 1]?.index ?? src.length;
      let d = 0,
        i = m.index + m[0].indexOf(m[2]) + 1;
      for (; i < end; i++) {
        const c = src[i];
        if (c === '\\') i++;
        else if (c === '{') d++;
        else if (c === '}' && d) d--;
        else if (!d && c === (m[2] === '{' ? '}' : ')')) return false;
      }
      return true;
    })?.[3] ?? ''
  );
}
/** Entries without the parts that every reference has. */
const thin = (l: BibEntry[], added: Set<string>) =>
  l
    .filter((e) => added.has(e.key))
    .flatMap((e) => {
      const no = [
        !e.f.author && !e.f.editor && !e.f.organization && !e.f.institution && 'author',
        !e.f.title && 'title',
        !e.f.year && !e.f.date && 'year',
      ].filter(Boolean);
      return no.length ? [`${e.key} has no ${no.join(', no ')}.`] : [];
    });
/** Citations and references in new text that lead nowhere. */
function unknown(doc: PMNode, nodes: PMNode[]): string[] {
  const t = new Set(computeNumbering(doc).targets.keys());
  doc.descendants((n) => {
    if (n.type === N.bibitem) t.add(n.attrs.id);
    return !n.isTextblock;
  });
  for (const n of nodes) if (n.attrs.id) t.add(n.attrs.id);
  const c = new Set<string>(),
    r = new Set<string>();
  for (const x of nodes)
    x.descendants((n) => {
      if (n.type === N.citation) {
        for (const i of n.attrs.ids) if (!t.has(i)) c.add(i);
      } else if (n.type === N.crossref && !t.has(n.attrs.target)) r.add(n.attrs.target);
    });
  return [
    c.size ? `No reference has the key ${[...c].join(', ')}. Add it with "add_references".` : '',
    r.size ? `Nothing has the label ${[...r].join(', ')}.` : '',
  ].filter(Boolean);
}
