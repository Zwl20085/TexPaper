import { DOMParser as PMParser, Fragment, type Node as PMNode } from 'prosemirror-model';
import type { Command } from 'prosemirror-state';
import { addSymbols } from '../model/nomen';
import { __insertCells as insertCells, isInTable, selectedRect } from 'prosemirror-tables';
import { fromSymbolFont } from '../latex/chars';
import { mathmlToLatex, ommlToLatex } from '../import/mathimport';
import { newId, schema } from '../model/schema';

const N = schema.nodes;
/** `<img src="…">` whose bytes are at hand, or null when the clipboard only names a file. */
export interface Pasted {
  html: string;
  images: { id: string; src: string }[];
}

// "2.1 Method" and "3 Results" carry a typed number; "2 kW Prototype" and "3 Phase Inverter" do not.
const NUMBER =
  /^\s*(?:\d+\.\d+(?:\.\d+)*[.)]?(?=\s+[A-Z])|\d+[.)]|\d+(?=\s+[A-Z][a-z]{2,})(?!\s+(?:Phase|Level|Stage|Step|Port|Switch|Leg|Bit|Dimension|Pole|Slot|Phases|Levels)\b)|[IVX]+\.|[A-Z]\.|Appendix [A-Z][.:]?)[\s\u00a0]+(?=\S)/;
const el = (d: Document, tag: string, attrs: Record<string, string>) => {
  const e = d.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Turns what Word, Excel, PowerPoint and web pages put on the clipboard into this editor's own markup. */
export function readHtml(html: string, inTable = false): Pasted {
  // Word hides its equations in conditional comments, next to a picture for programs that cannot read them.
  const eqs: string[] = [];
  const keep = (_m: string, x: string) => {
    eqs.push(x);
    return `<span data-omml="${eqs.length - 1}"></span>`;
  };
  html = html
    .replace(/<!--\[if gte msEquation \d+\]>([\s\S]*?)<!\[endif\]-->/gi, keep)
    .replace(/<!\[if !msEquation\]>[\s\S]*?<!\[endif\]>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[[^\]>]*\]>/g, '')
    .replace(/<\/?o:p[^>]*>/gi, '');
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('style,script,meta,link,xml,title,noscript').forEach((e) => e.remove());
  for (const m of d.querySelectorAll('.katex, .MathJax, mjx-container')) {
    const t = m.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
    if (t) m.replaceWith(math(d, t.trim(), !!m.closest('.katex-display')));
  }
  for (const s of d.querySelectorAll('[data-omml]')) {
    const src = eqs[Number((s as HTMLElement).dataset.omml)].replace(/<(m:\w+)([^>]*)\/>/g, '<$1$2></$1>');
    const box = new DOMParser().parseFromString(src, 'text/html').body;
    const para = !!box.querySelector('m\\:omathpara') || /<m:oMathPara/i.test(src);
    const list = [...box.querySelectorAll('*')].filter((e) => e.localName === 'm:omath');
    s.replaceWith(
      ...(list.length ? list : [box])
        .map((o) => math(d, ommlToLatex(o).trim(), para))
        .filter((x) => x.getAttribute('data-math') || x.getAttribute('data-eq')),
    );
  }
  for (const m of d.querySelectorAll('math')) {
    const t = mathmlToLatex(m).trim();
    if (t) m.replaceWith(math(d, t, m.getAttribute('display') === 'block'));
    else m.remove();
  }
  // Greek typed with Word's Symbol font arrives as Latin letters.
  for (const s of d.querySelectorAll('[style*="Symbol" i], font[face="Symbol" i], [style*="mso-char-type:symbol" i]')) {
    const st = s.getAttribute('style') ?? '';
    if (
      /mso-list:\s*Ignore/i.test(st) ||
      s.querySelector('[style*="mso-list:Ignore" i]') ||
      s.closest('[style*="mso-list:Ignore" i]') ||
      !(
        /(^|[;\s])font-family:\s*["']?Symbol\b/i.test(st) ||
        (/mso-char-type:\s*symbol/i.test(st) && /Symbol/.test(st)) ||
        s.getAttribute('face')
      )
    )
      continue;
    const w = d.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) w.currentNode.textContent = fromSymbolFont(w.currentNode.textContent ?? '');
  }
  for (const s of d.querySelectorAll('[style*="mso-text-raise" i]')) {
    const v = parseFloat(/mso-text-raise:\s*(-?[\d.]+)/i.exec(s.getAttribute('style') ?? '')?.[1] ?? '0');
    if (v && !s.closest('sub,sup')) {
      const w = d.createElement(v < 0 ? 'sub' : 'sup');
      w.append(...s.childNodes);
      s.append(w);
    }
  }
  // Word puts its footnotes at the end and links to them.
  for (const f of d.querySelectorAll('[id^="ftn"], [id^="edn"]')) {
    const a = d.querySelector(`a[href$="#_${f.id}"]`);
    const t = (f.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\[?\w+\]?\s*/, '');
    if (a && !f.contains(a)) {
      a.replaceWith(el(d, 'span', { 'data-footnote': t }));
      const box = f.parentElement;
      f.remove();
      if (box && /footnote-list|endnote-list/i.test(box.getAttribute('style') ?? '')) box.remove();
    }
  }
  for (const x of d.querySelectorAll('[style*="footnote-list" i], [style*="endnote-list" i]')) x.remove();
  wordLists(d);
  for (const e of d.querySelectorAll('h1,h2,h3,h4,h5')) {
    const w = d.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    const t = w.nextNode();
    if (t && !(e as HTMLElement).dataset.id)
      t.textContent = (t.textContent ?? '').replace(/\s*\n\s*/g, ' ').replace(NUMBER, '');
  }
  for (const c of d.querySelectorAll('td,th')) {
    const p = c.querySelector('p,div');
    const a = (
      c.getAttribute('align') ||
      (c as HTMLElement).style.textAlign ||
      p?.getAttribute('align') ||
      (p as HTMLElement | null)?.style.textAlign ||
      (/(^|;)\s*text-align:\s*(\w+)/.exec(c.getAttribute('style') ?? '')?.[2] ?? '')
    ).toLowerCase();
    if (['left', 'right', 'center'].includes(a)) c.setAttribute('data-align', a);
    else if (
      /^[\s\d.,+−–-]*$/.test(c.textContent ?? '') === false &&
      c.closest('table')?.querySelector('[class^="xl"]')
    )
      c.setAttribute('data-align', 'left');
  }
  // Cells that claim to span more than the table has.
  for (const t of d.querySelectorAll('table')) {
    const n = t.rows.length,
      w = Math.max(
        1,
        ...[...t.rows].map((r) => [...r.cells].reduce((k, c) => k + (c.colSpan > 60 ? 1 : c.colSpan), 0)),
      );
    [...t.rows].forEach((r, k) => {
      for (const c of r.cells) {
        if (c.colSpan > w) c.colSpan = w;
        if (c.rowSpan > n - k || !c.rowSpan) c.rowSpan = n - k;
      }
    });
  }
  // Formatting that belongs to the source document, not to an IEEE paper, stays behind.
  for (const p of d.querySelectorAll('p')) p.removeAttribute('data-fmt');
  if (!inTable)
    for (const t of d.querySelectorAll('table')) {
      if (t.parentElement?.closest('table') || t.closest('[data-node=table]')) continue;
      const w = el(d, 'div', { 'data-node': 'table' }),
        c = d.createElement('figcaption');
      t.replaceWith(w);
      w.append(c, t);
      t.querySelectorAll('caption,colgroup').forEach((e) => {
        if (e.tagName === 'CAPTION') c.textContent = e.textContent;
        e.remove();
      });
      const before = w.previousElementSibling;
      if (
        !c.textContent &&
        before &&
        /^\s*TABLE\s+([IVX]+|\d+)/i.test(before.textContent ?? '') &&
        (before.textContent ?? '').length < 250
      ) {
        c.textContent = (before.textContent ?? '').replace(/^\s*TABLE\s+([IVX]+|\d+)[.:\s]*/i, '').trim();
        before.remove();
      }
      const r = t.querySelector('tr');
      if (r && !r.querySelector('th'))
        for (const td of [...r.children]) {
          const th = d.createElement('th');
          th.append(...td.childNodes);
          for (const a of ['colspan', 'rowspan', 'data-align']) {
            const v = td.getAttribute(a);
            if (v) th.setAttribute(a, v);
          }
          td.replaceWith(th);
        }
    }
  const images: Pasted['images'] = [];
  for (const i of d.querySelectorAll('img')) {
    const src = i.getAttribute('src') ?? '';
    if (Number(i.getAttribute('width') ?? 99) < 3) {
      i.remove();
      continue;
    }
    const id = `img-${images.length}`;
    images.push({ id, src });
    const m = el(d, 'figure', { 'data-images': '[]', 'data-pending': id });
    i.replaceWith(m);
    let p = m.parentElement;
    while (
      p &&
      p !== d.body &&
      !/^(TD|TH|LI)$/.test(p.tagName) &&
      !(p.textContent ?? '').trim() &&
      p.children.length === 1
    ) {
      p.replaceWith(m);
      p = m.parentElement;
    }
  }
  for (const s of d.querySelectorAll('body > svg, p > svg, div > svg')) {
    const id = `img-${images.length}`;
    images.push({ id, src: `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(s))}` });
    s.replaceWith(el(d, 'figure', { 'data-images': '[]', 'data-pending': id }));
  }
  // "Fig. 3. Caption" under a pasted picture becomes its caption.
  for (const f of d.querySelectorAll('figure[data-pending]')) {
    const n = f.nextElementSibling;
    const m = n?.tagName === 'P' && /^\s*(?:Fig(?:ure)?\.?|图)\s*\d+\s*[.:：]?\s*/i.exec(n.textContent ?? '');
    if (!n || !m || (n.textContent ?? '').length > 600) continue;
    let k = m[0].length;
    const w = d.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    while (k > 0 && w.nextNode()) {
      const t = w.currentNode.textContent!;
      w.currentNode.textContent = t.slice(k);
      k -= t.length;
    }
    const c = d.createElement('figcaption');
    c.append(...n.childNodes);
    f.append(c);
    n.remove();
  }
  return { html: d.body.innerHTML, images };
}
const math = (d: Document, latex: string, block: boolean) =>
  block
    ? el(d, 'div', { 'data-eq': latex, 'data-id': '', 'data-numbered': 'true' })
    : el(d, 'span', { 'data-math': latex });

/** Word marks list items with a style, not with <ul> or <ol>. */
function wordLists(d: Document) {
  const LV = /mso-list:\s*(?:l\d+)\s+level(\d+)/i;
  const done = new Set<Element>(),
    marks = new Map<Element, boolean>();
  for (const p of [...d.querySelectorAll('p,h1,h2,h3,h4')]) {
    if (done.has(p)) continue;
    const st = p.getAttribute('style') ?? '';
    if (!LV.test(st)) continue;
    const heading = /^H\d$/.test(p.tagName);
    const run: { e: Element; level: number; ordered: boolean }[] = [];
    for (
      let e: Element | null = p;
      e && LV.test(e.getAttribute('style') ?? '') && (heading ? e === p : e.tagName === 'P');
      e = e.nextElementSibling
    ) {
      const mark = [...e.querySelectorAll('[style*="mso-list" i]')].find((x) =>
        /mso-list:\s*Ignore/i.test(x.getAttribute('style') ?? ''),
      );
      const t = (mark?.textContent ?? '').replace(/[\s\u00a0]/g, '');
      mark?.remove();
      done.add(e);
      run.push({
        e,
        level: Number(LV.exec(e.getAttribute('style') ?? '')![1]),
        ordered: marks.get(e) ?? /^[([]?([0-9]+|[a-z]{1,4}|[A-Z]{1,4})[.)\]]/.test(t),
      });
    }
    if (heading) continue;
    for (const [k, r] of run.entries())
      if (k && r.level <= run[0].level && r.ordered !== run[0].ordered) {
        for (const x of run.splice(k)) (done.delete(x.e), marks.set(x.e, x.ordered));
        break;
      }
    const root = d.createElement(run[0].ordered ? 'ol' : 'ul');
    p.before(root);
    const stack = [{ list: root as Element, level: run[0].level }];
    for (const r of run) {
      while (stack.length > 1 && r.level < stack.at(-1)!.level) stack.pop();
      if (r.level > stack.at(-1)!.level) {
        const li = stack.at(-1)!.list.lastElementChild;
        if (li) {
          const l = d.createElement(r.ordered ? 'ol' : 'ul');
          li.append(l);
          stack.push({ list: l, level: r.level });
        }
      }
      const li = d.createElement('li'),
        q = d.createElement('p');
      q.append(...r.e.childNodes);
      li.append(q);
      stack.at(-1)!.list.append(li);
      r.e.remove();
    }
  }
}

/** Pictures inside RTF, in document order. Word puts EMF and PNG originals there when the HTML only names a file. */
export function rtfPictures(rtf: string): { data: Uint8Array; name: string }[] {
  const out: { data: Uint8Array; name: string }[] = [];
  for (let i = rtf.indexOf('\\pict'); i >= 0; i = rtf.indexOf('\\pict', i + 5)) {
    if (/\\nonshppict\s*\{?\s*$/.test(rtf.slice(Math.max(0, i - 24), i))) continue;
    let j = i + 5,
      d = 0,
      head = '',
      hex = '';
    for (; j < rtf.length; j++) {
      const c = rtf[j];
      if (c === '{') {
        d++;
        continue;
      }
      if (c === '}') {
        if (!d) break;
        d--;
        continue;
      }
      if (d) continue;
      if (c === '\\') {
        const m = /^\\[a-z]+-?\d* ?/.exec(rtf.slice(j, j + 40));
        if (m) {
          head += m[0];
          j += m[0].length - 1;
          if (/^\\bin/.test(m[0])) break;
        }
        continue;
      }
      let k = j;
      while (k < rtf.length && /[0-9a-fA-F\s]/.test(rtf[k])) k++;
      hex += rtf.slice(j, k);
      if (k === j) k++;
      j = k - 1;
    }
    const ext = /emfblip/.test(head)
      ? 'emf'
      : /pngblip/.test(head)
        ? 'png'
        : /jpegblip/.test(head)
          ? 'jpg'
          : /wmetafile/.test(head)
            ? 'wmf'
            : '';
    const h = hex.replace(/\s+/g, '');
    if (!ext || h.length < 40) continue;
    const data = new Uint8Array(h.length >> 1);
    for (let k = 0; k < data.length; k++) data[k] = parseInt(h.substr(k * 2, 2), 16);
    out.push({ data, name: `pasted.${ext}` });
    i = j;
  }
  return out;
}

export const isGrid = (t: string) =>
  /\t/.test(t) &&
  t.trim().split('\n').length < 2000 &&
  t
    .trim()
    .split('\n')
    .every((l, _i, a) => a.length === 1 || l.includes('\t'));
const cellsOf = (html: string): PMNode[][] | null => {
  const d = new DOMParser().parseFromString(html, 'text/html');
  const t = d.querySelector('table');
  if (!t) return null;
  const rest = d.body.cloneNode(true) as HTMLElement;
  rest.querySelectorAll('table, style, script, title').forEach((x) => x.remove());
  if (rest.textContent!.trim()) return null; // Words around the table must not get lost.
  const parser = PMParser.fromSchema(schema);
  return [...t.querySelectorAll('tr')].map((tr) =>
    [...tr.children].map((c) => {
      const f = parser.parse(c, { topNode: N.table_cell.create() });
      const a = c.getAttribute('data-align') ?? 'center';
      return N.table_cell.create(
        { align: a, colspan: Number(c.getAttribute('colspan')) || 1, rowspan: Number(c.getAttribute('rowspan')) || 1 },
        f.content.size ? f.content : N.paragraph.create(),
      );
    }),
  );
};
export const gridCells = (t: string): PMNode[][] =>
  t
    .replace(/\r/g, '')
    .replace(/\n$/, '')
    .split('\n')
    .map((l) =>
      l.split('\t').map((c) => {
        const s = c.trim().replace(/^"([\s\S]*)"$/, '$1');
        return N.table_cell.create({ align: 'center' }, N.paragraph.create(null, s ? schema.text(s) : null));
      }),
    );
/** Excel or Word cells pasted inside a table fill it from the cursor, growing it when needed. */
export function fillCells(rows: PMNode[][] | null): Command {
  return (state, dispatch) => {
    if (!rows?.length || !isInTable(state)) return false;
    if (rows.some((r) => r.length > 1) && addSymbols(rows)(state, dispatch)) return true;
    const rect = selectedRect(state);
    const width = Math.max(...rows.map((r) => r.reduce((a, c) => a + c.attrs.colspan, 0)));
    const list = rows.map((r, k) => {
      const cells = r.map((c, i) => {
        const row = rect.table.maybeChild(rect.top + k),
          old = row?.maybeChild(Math.min(rect.left + i, (row?.childCount ?? 1) - 1));
        return old?.type === N.table_header ? N.table_header.create(c.attrs, c.content) : c;
      });
      let w = cells.reduce((a, c) => a + c.attrs.colspan, 0);
      while (w++ < width) cells.push(N.table_cell.createAndFill()!);
      return Fragment.fromArray(cells);
    });
    if (dispatch) insertCells(state, dispatch, rect.tableStart, rect, { width, height: rows.length, rows: list });
    return true;
  };
}
export const fillFromHtml = (html: string) => fillCells(cellsOf(readHtml(html, true).html));
export function tableFromGrid(t: string): PMNode {
  const rows = gridCells(t),
    w = Math.max(...rows.map((r) => r.length));
  return N.table_block.create({ id: newId('tab') }, [
    N.caption.create(),
    N.table.create(
      null,
      rows.map((r, i) => {
        while (r.length < w) r.push(N.table_cell.createAndFill()!);
        return N.table_row.create(null, i ? r : r.map((c) => N.table_header.create(c.attrs, c.content)));
      }),
    ),
  ]);
}

const FIRST =
  /(?:^|[\s(])(?:zero|high|low|grid|three|two|single|dual|half|full|soft|hard|real|line|dc|ac|on|off|self|non|power|phase|closed|open|current|voltage|wide|long|short|steady|state|large|small|second|first|fast|slow|well|model|data|cross|duty|cycle|series|side|loss|band|frequency|order|loop|level|end|mode|peak|time|feed|field|fault|gate|heat|hot|cost|load|mid|multi|neutral|point|pulse|rare|signal|sine|space|switched|third|water|air|e|x|d|q)-$/i;
/** Whether a hyphen at a line end belongs to the word: it does in "zero-voltage-/switching". */
function keepHyphen(before: string, next: string, all: string): boolean {
  const a = /(\S+)-$/.exec(before)?.[1] ?? '',
    b = /^[a-z]+/.exec(next)?.[0] ?? '';
  const has = (w: string) => all.toLowerCase().includes(w.toLowerCase());
  if (has(`${a.split('-').pop()}-${b}`)) return true;
  if (has(a.split('-').pop() + b)) return false;
  return a.includes('-') || FIRST.test(before);
}
/** Plain text: joins the lines a PDF viewer broke, and mends words hyphenated at line ends. */
export function reflow(t: string, single: boolean): string {
  t = t.replace(/\r\n?/g, '\n');
  const lines = t.split('\n');
  const full = lines.filter((l) => l.trim());
  if (full.length < 2) return t;
  const len = full.map((l) => l.trim().length).sort((a, b) => a - b),
    mid = len[len.length >> 1];
  const wrapped =
    full.length > 2 &&
    mid >= 28 &&
    mid <= 140 &&
    full.filter((l) => !/[.:;?!]["”)]?\s*$/.test(l)).length > full.length * 0.45;
  if (!wrapped && !single) return t;
  let out = '';
  lines.forEach((l, i) => {
    const s = l.trim();
    if (!s) {
      if (single && out && !out.endsWith(' ')) out += ' ';
      else if (!single && !/\n$/.test(out)) out += '\n';
      return;
    }
    out += s;
    const next = lines[i + 1]?.trim();
    if (next === undefined || !next) return;
    if (/[a-z]-$/.test(s) && /^[a-z]/.test(next)) {
      if (!keepHyphen(s, next, t)) out = out.slice(0, -1);
    } else if (!single && /[.?!]["”)]?$/.test(s) && s.length < mid * 0.8) out += '\n';
    else out += /[-–/]$/.test(s) ? '' : ' ';
  });
  return single ? out.replace(/\s*\n\s*/g, ' ').trim() : out;
}

/** Plain references, one string each. Lines a PDF viewer wrapped are joined again. */
export function splitRefs(t: string): string[] {
  t = t.replace(/\r\n?/g, '\n').trim();
  const NUM_AT = /^\s*(?:\[\d+\]|\(\d+\)|\d{1,3}[.)])\s+/;
  const lines = t.split('\n');
  const join = (l: string[]) => reflow(l.join('\n'), true).replace(/\s+/g, ' ').trim();
  const marked = lines.filter((l) => NUM_AT.test(l)).length;
  let groups: string[][] = [];
  if (marked && NUM_AT.test(lines[0])) {
    for (const l of lines)
      if (NUM_AT.test(l) || !groups.length) groups.push([l]);
      else groups.at(-1)!.push(l);
  } else if (/\n\s*\n/.test(t)) groups = t.split(/\n\s*\n/).map((b) => b.split('\n'));
  // Without numbers, a reference ends with a full stop, a year or a link.
  else
    for (const l of lines) {
      const last = groups.at(-1);
      if (last && (!/(\.|\d{4}|\/\S+)\s*$/.test(last.at(-1)!) || /^[a-z(]|^(vol|no|pp|doi)\b/.test(l.trim())))
        last.push(l);
      else groups.push([l]);
    }
  return groups
    .map(join)
    .map((s) => s.replace(NUM_AT, ''))
    .filter(Boolean);
}
