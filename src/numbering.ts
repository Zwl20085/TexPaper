import type { Node as PMNode } from 'prosemirror-model';

export type RefKind = 'fig' | 'tab' | 'eq' | 'sec' | 'cite';
export interface Target { kind: RefKind; num: string; pos: number; text: string }
export interface Numbering {
  targets: Map<string, Target>;
  /** What each heading shows before its text. */
  headings: Map<number, string>;
  order: string[];
  sig: string;
}

export function roman(x: number): string {
  let s = '';
  for (const [v, r] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const)
    while (x >= v) { s += r; x -= v; }
  return s;
}
const alpha = (x: number) => String.fromCharCode(64 + x);

/** Numbers everything the way IEEEtran does. Shared by the editor and the Word export. */
export function computeNumbering(doc: PMNode): Numbering {
  const targets = new Map<string, Target>();
  const headings = new Map<number, string>();
  const order: string[] = []; const seen = new Set<string>();
  const h = [0, 0, 0, 0]; let app = 0, fig = 0, tab = 0, eq = 0, bib = 0, fn = 0;
  const sig: string[] = [];
  const put = (id: string, t: Target) => { sig.push(id + '=' + t.num); if (id && !targets.has(id)) targets.set(id, t); };
  doc.descendants((n, pos) => {
    switch (n.type.name) {
      case 'text': return false;
      case 'heading': {
        const { level, id, style } = n.attrs; let label = '', num = '';
        if (style === 'star') { sig.push('*'); headings.set(pos, ''); return true; }
        if (level === 1) {
          h[1] = h[2] = h[3] = 0;
          if (style === 'appendix') { num = alpha(++app); label = `Appendix ${num}`; } else { num = roman(++h[0]); label = `${num}. `; }
        } else {
          h[level - 1]++; for (let i = level; i < 4; i++) h[i] = 0;
          const top = app ? alpha(app) : roman(h[0]);
          const a = alpha(Math.max(1, h[1]));
          if (level === 2) { label = `${a}. `; num = `${top}-${a}`; }
          else if (level === 3) { label = `${h[2]}) `; num = `${top}-${a}${h[2]}`; }
          else { label = `${alpha(h[3]).toLowerCase()}) `; num = `${top}-${a}${h[2]}${alpha(h[3]).toLowerCase()}`; }
        }
        headings.set(pos, label); sig.push(label);
        put(id, { kind: 'sec', num, pos, text: n.textContent }); return true;
      }
      case 'figure': put(n.attrs.id, { kind: 'fig', num: String(++fig), pos, text: n.textContent }); return true;
      case 'table_block': put(n.attrs.id, { kind: 'tab', num: roman(++tab), pos, text: n.firstChild!.textContent }); return true;
      case 'equation':
        if (n.attrs.numbered) put(n.attrs.id, { kind: 'eq', num: String(++eq), pos, text: n.attrs.latex }); else sig.push('e');
        return false;
      case 'bibitem': put(n.attrs.id, { kind: 'cite', num: String(++bib), pos, text: n.textContent }); return true;
      case 'citation':
        for (const id of n.attrs.ids) if (!seen.has(id)) { seen.add(id); order.push(id); }
        sig.push('c' + n.attrs.ids.join()); return false;
      case 'crossref': sig.push('r' + n.attrs.target + n.attrs.bare); return false;
      case 'footnote': sig.push('f' + ++fn); return false;
    }
    return true;
  });
  return { targets, headings, order, sig: sig.join('|') };
}

/** "[1], [3]–[5]", matching the cite package with IEEEtran. */
export function citeText(ids: string[], targets: Map<string, Target>): string {
  const nums = [...new Set(ids.map((i) => Number(targets.get(i)?.num ?? 0)))].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < nums.length;) {
    let j = i; while (j + 1 < nums.length && nums[j] && nums[j + 1] === nums[j] + 1) j++;
    if (j - i >= 2) out.push(`[${nums[i]}]–[${nums[j]}]`);
    else for (let k = i; k <= j; k++) out.push(`[${nums[k] || '?'}]`);
    i = j + 1;
  }
  return out.join(', ');
}

export function refText(target: Target | undefined, bare: boolean): string {
  if (!target) return '??';
  if (target.kind === 'eq') return bare ? target.num : `(${target.num})`;
  if (bare) return target.num;
  return { fig: 'Fig. ', tab: 'Table ', sec: 'Section ', cite: '' }[target.kind] + target.num;
}

/** Text such as "where V is …" after an equation continues the paragraph, unindented. */
export function isContinuation(prev: PMNode | null | undefined, n: PMNode): boolean {
  return prev?.type.name === 'equation' && (n.type.name === 'equation' || (n.type.name === 'paragraph' && /^[a-z]/.test(n.textContent)));
}
