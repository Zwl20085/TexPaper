import type { Agent } from '../files/desktop';
import type { Node as PMNode } from 'prosemirror-model';
import type { ParaFormat } from '../model/layout';
import type { Numbering } from '../model/numbering';
import { refText } from '../model/numbering';
import { renderMath } from '../model/math';
import { newOnes, readRefs } from '../import/refread';
import { polishTyped, wireMathfield } from './mathfield';
import type { FontFormat } from '../editor/commands';
import { h, modal, plain, primary } from './dom';

const PALETTE: [string, string][][] = [
  [
    ['\\frac{a}{b}', '\\frac{#@}{#?}'],
    ['\\sqrt{x}', '\\sqrt{#@}'],
    ['x^{n}', '#@^{#?}'],
    ['x_{n}', '#@_{#?}'],
    ['x_{n}^{m}', '#@_{#?}^{#?}'],
    ['\\sum_{i}^{n}', '\\sum_{#?}^{#?}'],
    ['\\int_{a}^{b}', '\\int_{#?}^{#?}'],
    ['\\lim_{x}', '\\lim_{#?}'],
    ['\\frac{\\mathrm{d}x}{\\mathrm{d}t}', '\\frac{\\mathrm{d}#?}{\\mathrm{d}#?}'],
    ['\\dot{x}', '\\dot{#@}'],
    ['\\hat{x}', '\\hat{#@}'],
    ['\\bar{x}', '\\bar{#@}'],
    ['\\mathbf{A}', '\\mathbf{#@}'],
    ['\\mathrm{ab}', '\\mathrm{#@}'],
    ['\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}', '\\begin{bmatrix}#?&#?\\\\#?&#?\\end{bmatrix}'],
    ['\\begin{cases}a\\\\b\\end{cases}', '\\begin{cases}#?&#?\\\\#?&#?\\end{cases}'],
  ],
  [
    'alpha',
    'beta',
    'gamma',
    'delta',
    'varepsilon',
    'eta',
    'theta',
    'lambda',
    'mu',
    'pi',
    'rho',
    'sigma',
    'tau',
    'varphi',
    'psi',
    'omega',
    'Delta',
    'Phi',
    'Psi',
    'Omega',
    'Sigma',
  ].map((s) => [`\\${s}`, `\\${s}`] as [string, string]),
  [
    'times',
    'cdot',
    'pm',
    'leq',
    'geq',
    'neq',
    'approx',
    'propto',
    'infty',
    'partial',
    'nabla',
    'in',
    'forall',
    'rightarrow',
    'Rightarrow',
    'angle',
    'parallel',
    'perp',
  ].map((s) => [`\\${s}`, `\\${s}`] as [string, string]),
];
export interface MathField extends HTMLElement {
  value: string;
  getValue(f?: string): string;
  setValue(v: string, o?: object): void;
  insert(s: string, o?: object): boolean;
  mathVirtualKeyboardPolicy: string;
  smartFence: boolean;
  executeCommand(c: string | string[]): boolean;
  position: number;
  inlineShortcuts: Record<string, unknown>;
}
let mathlive: Promise<unknown> | null = null;
export const loadMathlive = () =>
  (mathlive ??= Promise.all([import('mathlive'), import('mathlive/fonts.css')]).then(([m]) => {
    m.MathfieldElement.soundsDirectory = null;
    m.MathfieldElement.fontsDirectory = null;
    return customElements.whenDefined('math-field');
  }));

export interface MathResult {
  latex: string;
  numbered: boolean;
  display: boolean;
}
export async function equationDialog(init: MathResult): Promise<MathResult | null> {
  await loadMathlive();
  let out: MathResult | null = null;
  await modal(
    'Equation',
    (close) => {
      const mf = document.createElement('math-field') as MathField;
      mf.mathVirtualKeyboardPolicy = 'manual';
      mf.setAttribute('aria-label', 'Equation');
      const src = h('textarea', { spellcheck: false, rows: 3, value: init.latex, 'aria-label': 'LaTeX' });
      const prev = h('div', { class: 'eqprev' });
      // The visual field cannot hold every construct; multi-line LaTeX is edited as source.
      const visual = (s: string) =>
        !/\\\\|&/.test(s.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}/g, '')) &&
        !/\\begin\{(aligned|split|gathered)/.test(s);
      let from: 'mf' | 'src' | null = null;
      const show = () => {
        prev.innerHTML = src.value.trim() ? renderMath(src.value, true) : '';
        mf.classList.toggle('off', !visual(src.value));
      };
      const num = h('input', { type: 'checkbox', checked: init.numbered }),
        disp = h('input', { type: 'checkbox', checked: init.display });
      // The visual field reports edits a moment late, so read it directly when closing.
      let mf0 = '';
      const pull = () => polishTyped(mf.getValue('latex'), init.latex);
      const ok = () => {
        if (visual(src.value) && document.activeElement === mf) mf.executeCommand(['complete', 'accept-all']);
        if (visual(src.value) && document.activeElement !== src && pull() !== mf0) src.value = pull();
        out = { latex: src.value.trim(), numbered: num.checked, display: disp.checked };
        close();
      };
      src.addEventListener('input', () => {
        if (visual(src.value)) {
          from = 'src';
          mf.setValue(src.value, { silenceNotifications: true });
          from = null;
        }
        show();
      });
      mf.addEventListener('input', () => {
        if (from) return;
        src.value = pull();
        show();
      });
      const enter = (e: KeyboardEvent) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (e.target === mf && !e.shiftKey))) {
          e.preventDefault();
          e.stopPropagation();
          ok();
        }
      };
      mf.addEventListener('keydown', enter, true);
      src.addEventListener('keydown', enter);
      const pal = h(
        'div',
        { class: 'palette' },
        ...PALETTE.map((g) =>
          h(
            'div',
            { class: 'prow' },
            ...g.map(([show1, ins]) => {
              const b = h('button', {
                type: 'button',
                title: show1,
                'aria-label': show1,
                onclick: () => {
                  if (visual(src.value) || !src.value) {
                    mf.insert(ins, { focus: true, format: 'latex' });
                    src.value = pull();
                  } else {
                    src.setRangeText(ins.replace(/#[@?]/g, ''), src.selectionStart, src.selectionEnd, 'end');
                    src.focus();
                  }
                  show();
                },
              });
              b.innerHTML = renderMath(show1, false);
              return b;
            }),
          ),
        ),
      );
      return {
        body: [
          pal,
          h('label', { class: 'lab' }, 'Type here'),
          mf,
          h('label', { class: 'lab' }, 'LaTeX (use && to align and \\\\ for a new line)'.replace('&&', '&')),
          src,
          h('label', { class: 'lab' }, 'Preview'),
          prev,
          h('div', { class: 'checks' }, h('label', {}, disp, ' On its own line'), h('label', {}, num, ' Numbered')),
        ],
        actions: [plain('Cancel', close), primary('OK', ok)],
        onOpen: () => {
          if (visual(init.latex)) mf.setValue(init.latex, { silenceNotifications: true });
          wireMathfield(mf);
          mf0 = pull();
          show();
          setTimeout(() => (visual(init.latex) ? mf : src).focus(), 30);
        },
      };
    },
    'eqdlg',
  );
  return out;
}

export interface CiteResult {
  ids: string[];
  add: PMNode[];
}
/** One place to pick existing references and to add new ones. */
export async function citeDialog(doc: PMNode, num: Numbering, selected: string[]): Promise<CiteResult | null> {
  let out: CiteResult | null = null;
  const chosen = new Set(selected);
  const added: PMNode[] = [];
  await modal('Citation', (close) => {
    const items: { id: string; text: string; n: string }[] = [];
    doc.descendants((n) => {
      if (n.type.name === 'bibitem')
        items.push({
          id: n.attrs.id,
          text: n.textContent || '(empty reference)',
          n: num.targets.get(n.attrs.id)?.num ?? '',
        });
      return !n.isTextblock;
    });
    const list = h('div', { class: 'picklist' }),
      q = h('input', { type: 'search', placeholder: 'Search references', 'aria-label': 'Search references' });
    const draw = () => {
      const s = q.value.toLowerCase();
      const vis = items.filter((i) => i.text.toLowerCase().includes(s));
      list.replaceChildren(
        ...(vis.length
          ? vis.map((i) =>
              h(
                'label',
                {},
                h('input', {
                  type: 'checkbox',
                  checked: chosen.has(i.id),
                  onchange: (e: Event) => {
                    if ((e.target as HTMLInputElement).checked) chosen.add(i.id);
                    else chosen.delete(i.id);
                  },
                }),
                h('b', {}, i.n ? `[${i.n}]` : 'new'),
                h('span', {}, i.text),
              ),
            )
          : [h('p', { class: 'hint' }, items.length ? 'Nothing matches.' : 'No references yet. Paste one below.')]),
      );
    };
    q.addEventListener('input', draw);
    draw();
    const ta = h('textarea', {
        rows: 6,
        spellcheck: false,
        placeholder: '@article{…}, RIS, or copied references, several at once',
        'aria-label': 'New references',
      }),
      msg = h(
        'p',
        { class: 'hint' },
        'Paste as many as you like: BibTeX, RIS, or references copied from a paper, Google Scholar or CNKI. They are set in IEEE style.',
      );
    const add = (): boolean => {
      const s = ta.value.trim();
      if (!s) return true;
      const found = readRefs(s);
      if (!found.length) {
        msg.textContent = 'That could not be read. Check the braces.';
        msg.classList.add('err');
        return false;
      }
      const { add: fresh, ids, twice: dup } = newOnes(found, items);
      for (const { node } of fresh) {
        added.push(node);
        items.push({ id: node.attrs.id, text: node.textContent, n: '' });
      }
      for (const id of ids) chosen.add(id);
      ta.value = '';
      msg.classList.remove('err');
      msg.textContent = `${fresh.length} added${dup ? `, ${dup} already in the list` : ''}.`;
      draw();
      return true;
    };
    const ok = () => {
      if (!add()) return;
      out = { ids: [...chosen], add: added };
      close();
    };
    return {
      body: [q, list, h('h3', {}, 'Add new references'), ta, msg],
      actions: [plain('Add to list', () => void add()), plain('Cancel', close), primary('Insert', ok)],
      onOpen: () => (!items.length ? ta : q).focus(),
    };
  });
  return out;
}

export async function xrefDialog(
  num: Numbering,
  subs: Map<string, string[]> = new Map(),
  cur?: { target: string; bare: boolean; sub: string },
): Promise<{ target: string; bare: boolean; sub: string } | null> {
  let out: { target: string; bare: boolean; sub: string } | null = null;
  await modal('Cross-reference', (close) => {
    const kinds = [
      ['fig', 'Figures'],
      ['tab', 'Tables'],
      ['eq', 'Equations'],
      ['sec', 'Sections'],
      ['alg', 'Algorithms'],
    ] as const;
    const bare = h('input', { type: 'checkbox', checked: !!cur?.bare });
    const list = h('div', { class: 'picklist' });
    for (const [k, name] of kinds) {
      const it = [...num.targets].filter(([, t]) => t.kind === k);
      if (!it.length) continue;
      list.append(h('h3', {}, name));
      for (const [id, t] of it) {
        const text = h('span', {});
        if (k === 'eq') text.innerHTML = renderMath(t.text, false);
        else text.textContent = t.text || '(no caption)';
        list.append(
          h(
            'button',
            {
              type: 'button',
              class: `pick${cur?.target === id && !cur.sub ? ' on' : ''}`,
              onclick: () => {
                out = { target: id, bare: bare.checked, sub: '' };
                close();
              },
            },
            h('b', {}, refText(t, false)),
            text,
          ),
        );
        (subs.get(id) ?? []).forEach((s, i) => {
          const l = String.fromCharCode(97 + i);
          list.append(
            h(
              'button',
              {
                type: 'button',
                class: `pick subpick${cur?.target === id && cur.sub === l ? ' on' : ''}`,
                onclick: () => {
                  out = { target: id, bare: bare.checked, sub: l };
                  close();
                },
              },
              h('b', {}, `${refText(t, false)}(${l})`),
              h('span', {}, s || '(no caption)'),
            ),
          );
        });
      }
    }
    if (!list.children.length)
      list.append(h('p', { class: 'hint' }, 'Add a figure, table, numbered equation or heading first.'));
    return {
      body: [list, h('div', { class: 'checks' }, h('label', {}, bare, ' Number only'))],
      actions: [
        plain('Cancel', close),
        cur &&
          primary('OK', () => {
            out = { target: cur.target, bare: bare.checked, sub: cur.sub };
            close();
          }),
      ].filter((x) => !!x),
      onOpen: () => {
        const on = list.querySelector<HTMLElement>('.on');
        on?.scrollIntoView({ block: 'center' });
        on?.focus();
      },
    };
  });
  return out;
}

export async function infoDialog(attrs: Record<string, string>): Promise<Record<string, string> | null> {
  let out: Record<string, string> | null = null;
  await modal('Paper details', (close) => {
    const f = (k: string, label: string, ph = '') => {
      const i = h('input', { value: attrs[k], placeholder: ph });
      return { k, i, row: h('label', { class: 'field' }, label, i) };
    };
    const fs = [
      f('journal', 'Journal name in the page header'),
      f('issue', 'Volume line', 'VOL. XX, NO. X, XXXX 2026'),
      f('running', 'Header on odd pages', 'AUTHOR et al.: SHORT TITLE'),
    ];
    const pre = h('textarea', { rows: 6, spellcheck: false, value: attrs.preamble });
    return {
      body: [
        ...fs.map((x) => x.row),
        h('details', { open: !!attrs.preamble }, h('summary', {}, 'Extra LaTeX preamble (macros and packages)'), pre),
      ],
      actions: [
        plain('Cancel', close),
        primary('Save', () => {
          out = { preamble: pre.value };
          for (const x of fs) out[x.k] = x.i.value.trim();
          close();
        }),
      ],
    };
  });
  return out;
}
/** Word's Paragraph dialog, with the settings that matter in a paper. Empty means the journal's own format. */
export async function paraDialog(p: ParaFormat, own = 'journal'): Promise<ParaFormat | null> {
  let out: ParaFormat | null = null;
  await modal('Paragraph', (close) => {
    const sel = (label: string, v: string, o: [string, string][]) => {
      const s = h('select', {}, ...o.map(([k, l]) => h('option', { value: k }, l)));
      s.value = v;
      return { s, row: h('label', { class: 'field pf2' }, h('span', {}, label), s) };
    };
    const pt = (label: string, v: number | null, ph: string) => {
      const i = h('input', { type: 'number', min: 0, max: 200, step: 0.5, value: v ?? '', placeholder: ph });
      return { i, row: h('label', { class: 'field pf2' }, h('span', {}, label), i, h('span', {}, 'pt')) };
    };
    const exact = !!p.line && /pt$/.test(p.line);
    const al = sel('Alignment', p.align ?? '', [
      ['', `Justified (${own})`],
      ['left', 'Left'],
      ['center', 'Centered'],
      ['right', 'Right'],
    ]);
    const ln = sel('Line spacing', exact ? 'exact' : (p.line ?? ''), [
      ['', `Single (${own})`],
      ['1.15', '1.15'],
      ['1.5', '1.5 lines'],
      ['2', 'Double'],
      ['exact', 'Exactly'],
    ]);
    if (p.line && !exact && ln.s.value !== p.line) {
      ln.s.append(h('option', { value: p.line }, p.line));
      ln.s.value = p.line;
    }
    const at = pt('At', exact ? parseFloat(p.line!) : null, '12');
    at.row.hidden = !exact;
    ln.s.onchange = () => {
      at.row.hidden = ln.s.value !== 'exact';
    };
    const before = pt('Before', p.before, '0'),
      after = pt('After', p.after, '0'),
      ind = pt('First line indent', p.indent, own);
    const n = (i: HTMLInputElement) => {
      const v = parseFloat(i.value);
      return Number.isFinite(v) ? Math.min(200, Math.max(0, v)) : null;
    };
    return {
      body: [
        al.row,
        ind.row,
        before.row,
        after.row,
        ln.row,
        at.row,
        h(
          'p',
          { class: 'hint' },
          `${own === 'book' ? 'The book style' : 'IEEE'} sets these for you. Leave a field empty to keep the ${own}’s value.`,
        ),
      ],
      actions: [
        plain(own === 'book' ? 'Book format' : 'Journal format', () => {
          out = { align: null, line: null, before: null, after: null, indent: null };
          close();
        }),
        plain('Cancel', close),
        primary('OK', () => {
          out = {
            align: (al.s.value || null) as ParaFormat['align'],
            line: ln.s.value === 'exact' ? `${n(at.i) || 12}pt` : ln.s.value || null,
            before: n(before.i),
            after: n(after.i),
            indent: n(ind.i),
          };
          close();
        }),
      ],
    };
  });
  return out;
}
export async function textDialog(
  title: string,
  value: string,
  o: {
    hint?: string;
    code?: boolean;
    ok?: string;
    /** What is wrong with the text, or null. */ check?: (v: string) => string | null;
  } = {},
): Promise<string | null> {
  let out: string | null = null;
  await modal(title, (close) => {
    const bad = h('p', { class: 'err', role: 'alert' });
    const t = h('textarea', {
      rows: o.code ? 12 : 4,
      value,
      spellcheck: !o.code,
      class: o.code ? 'code' : '',
      'aria-label': title,
    });
    return {
      body: [t, bad, o.hint && h('p', { class: 'hint' }, o.hint)].filter(Boolean) as Node[],
      actions: [
        plain('Cancel', close),
        primary(o.ok ?? 'OK', () => {
          const m = o.check?.(t.value) ?? null;
          bad.textContent = m ?? '';
          if (m) return t.focus();
          out = t.value;
          close();
        }),
      ],
      onOpen: () => t.focus(),
    };
  });
  return out;
}
export async function confirmDialog(title: string, text: string, ok: string): Promise<boolean> {
  let r = false;
  await modal(title, (close) => ({
    body: [h('p', {}, text)],
    actions: [
      plain('Cancel', close),
      primary(ok, () => {
        r = true;
        close();
      }),
    ],
  }));
  return r;
}
export const listDialog = (title: string, intro: string, items: string[]) =>
  modal(title, (close) => ({
    body: [h('p', {}, intro), h('ul', { class: 'issues' }, ...items.map((i) => h('li', {}, i)))],
    actions: [primary('OK', close)],
  }));
export const logDialog = (log: string) =>
  modal(
    'LaTeX log',
    (close) => ({ body: [h('pre', { class: 'log' }, log)], actions: [primary('Close', close)] }),
    'widedlg',
  );

/** Word's Font dialog. Returns only what was changed. */
export async function fontDialog(f: FontFormat, sizes: number[], sample: string): Promise<Partial<FontFormat> | null> {
  let out: Partial<FontFormat> | null = null;
  await modal(
    'Font',
    (close) => {
      const sel = (label: string, v: string, o: [string, string][]) => {
        const s = h(
          'select',
          { 'aria-label': label, size: undefined },
          ...o.map(([k, l]) => h('option', { value: k }, l)),
        );
        if (![...s.options].some((x) => x.value === v)) s.append(h('option', { value: v }, v));
        s.value = v;
        s.onchange = () => draw();
        return { s, row: h('label', { class: 'field' }, label, s) };
      };
      const chk = (label: string, on: boolean) => {
        const i = h('input', { type: 'checkbox', checked: on, onchange: () => draw() });
        return { i, row: h('label', {}, i, ` ${label}`) };
      };
      const face = sel('Font', f.face, FACES),
        style = sel('Font style', `${+f.bold}${+f.italic}`, [
          ['00', 'Regular'],
          ['01', 'Italic'],
          ['10', 'Bold'],
          ['11', 'Bold italic'],
        ]),
        size = sel(
          'Size',
          String(f.size),
          sizes.map((x) => [String(x), String(x)]),
        ),
        color = sel('Font color', f.color, COLORS);
      const under = chk('Underline', f.underline),
        strike = chk('Strikethrough', f.strike),
        sup = chk('Superscript', f.script === 'sup'),
        sub = chk('Subscript', f.script === 'sub'),
        small = chk('Small capitals', f.caps === 'small'),
        all = chk('All capitals', f.caps === 'all');
      for (const [a, b] of [
        [sup, sub],
        [sub, sup],
        [small, all],
        [all, small],
      ])
        a.i.addEventListener('change', () => {
          if (a.i.checked) b.i.checked = false;
          draw();
        });
      const pv = h('div', { class: 'fontprev' }, sample || 'Sample text AaBbCc 123');
      const now = (): FontFormat => ({
        face: face.s.value as FontFormat['face'],
        size: Number(size.s.value),
        bold: style.s.value[0] === '1',
        italic: style.s.value[1] === '1',
        underline: under.i.checked,
        strike: strike.i.checked,
        caps: all.i.checked ? 'all' : small.i.checked ? 'small' : '',
        script: sup.i.checked ? 'sup' : sub.i.checked ? 'sub' : '',
        color: color.s.value,
      });
      const draw = () => {
        const n = now();
        pv.style.cssText = `font-family:${{ serif: '"Times New Roman",serif', sans: 'Arial,sans-serif', mono: '"Courier New",monospace' }[n.face]};font-size:${n.size * (n.script ? 0.7 : 1) * 1.4}pt;font-weight:${n.bold ? 700 : 400};font-style:${n.italic ? 'italic' : 'normal'};text-decoration:${[n.underline && 'underline', n.strike && 'line-through'].filter(Boolean).join(' ') || 'none'};color:#${n.color || '000'};font-variant:${n.caps === 'small' ? 'small-caps' : 'normal'};text-transform:${n.caps === 'all' ? 'uppercase' : 'none'}`;
      };
      draw();
      return {
        body: [
          h('div', { class: 'cols4' }, face.row, style.row, size.row, color.row),
          h('h3', {}, 'Effects'),
          h('div', { class: 'cols3' }, under.row, sup.row, small.row, strike.row, sub.row, all.row),
          h('h3', {}, 'Preview'),
          pv,
          h(
            'p',
            { class: 'hint' },
            'IEEE papers are set in Times New Roman, 10 pt. Arial prints as Helvetica in the PDF.',
          ),
        ],
        actions: [
          plain('Cancel', close),
          primary('OK', () => {
            const n = now();
            out = Object.fromEntries(
              Object.entries(n).filter(([k, v]) => v !== f[k as keyof FontFormat]),
            ) as Partial<FontFormat>;
            close();
          }),
        ],
        onOpen: () => face.s.focus(),
      };
    },
    'fontdlg',
  );
  return out;
}
export const FACES: [string, string][] = [
  ['serif', 'Times New Roman'],
  ['sans', 'Arial'],
  ['mono', 'Courier New'],
];
export const COLORS: [string, string][] = [
  ['', 'Automatic (black)'],
  ['FF0000', 'Red'],
  ['C00000', 'Dark red'],
  ['0000FF', 'Blue (revised text)'],
  ['1F4E9E', 'Dark blue'],
  ['00803C', 'Green'],
  ['C55A11', 'Orange'],
  ['7030A0', 'Purple'],
  ['808080', 'Gray'],
];

const GROUPS: [string, string][] = [
  ['Common', '±×÷·°µ≤≥≠≈∞→←↔⇒√∑∫∂∇Δαβγδηθλπφω−–—…½¼¾²³™®©€'],
  ['Greek', 'αβγδεζηθικλμνξοπρςστυφχψωΓΔΘΛΞΠΣΥΦΨΩϵϑ'],
  ['Mathematics', '+−±∓×÷·∗∘∙=≠≈≡≅≃∼∝≜<>≤≥≪≫≲≳∑∏∫∮√∂∇∞∈∉∋⊂⊃⊆⊇∩∪∖∅∀∃∧∨¬⊕⊗⊙∠⊥∥⟨⟩⌈⌉⌊⌋′″ℓℏℜℑ∴∵⋯⋮⋱¹²³⁴⁵⁶⁷⁸⁹⁰⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉'],
  ['Circled numbers', '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳⓪❶❷❸❹❺❻❼❽❾❿➀➁➂➃➄➅➆➇➈➉'],
  ['Arrows', '←→↑↓↔↕↖↗↘↙⇐⇒⇑⇓⇔⇕⟵⟶⟹↦⇄⇆⇌↺↻⟲⟳➔➜➤➡⬅⬆⬇➥➨➲⏎'],
  ['Units and engineering', '°℃℉‰%µΩ℧Å∿⚡⌀⌁⚙⚛⚠☢☣♻⌂⌘№℗™®©℠½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞♂♀'],
  ['Shapes and ticks', '■□▪▫▬▲△▼▽▶►◀◁◄◆◇◊○●◎◉◐◑◌◯◦★☆✦✧✩✪✶✱✲✳✴✵✷✸✹❖❏❐❑❒☐☑☒✓✗✘✚✝✠'],
  ['Punctuation', '–—…‘’“”„«»‹›•·§¶†‡¡¿‽©®™€£¥¢¤ªº\u00a0\u2009'],
  ['Letters', 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿāăąćčďđēęěğīłńňőœřśšşťůűźžż'],
  [
    'For fun',
    '☺☹☻😀😁😂😃😉😊😍😎😐😢😭😮♥♡❤❥❣♠♤♣♧♦♢♩♪♫♬♭♮♯☀☼☁☂☃☄☾☽❄❅❆☕☘✿❀❉❋☎☏✆✈✉✂✍✌☝☚☛☜☞✎✏✐✒⚀⚁⚂⚃⚄⚅♔♕♖♗♘♙♚♛♜♝♞♟☮☯⚐⚑⚒⚓⚔⚖⚗⚜☠♨❦❧',
  ],
];
/** Every symbol of the Insert Symbol window that both outputs can print. */
export const SYMBOLS = GROUPS.map(([n, s]) => [n, [...new Set([...s])]] as [string, string[]]);
const nameOf = (c: string) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
/** Stays open, so that several symbols can go in one after the other. */
export async function symbolDialog(put: (c: string) => void, ok: (c: string) => boolean): Promise<void> {
  const recent = (JSON.parse(localStorage.getItem('symbols') || '[]') as string[]).filter((c) => typeof c === 'string');
  await modal(
    'Symbol',
    (close) => {
      const grid = h('div', { class: 'symgrid', role: 'listbox', 'aria-label': 'Symbols' }),
        used = h('div', { class: 'symrow' }),
        tabs = h('div', { class: 'symtabs', role: 'tablist' }),
        big = h('div', { class: 'symbig' }),
        info = h('div', { class: 'hint' });
      let cur = '';
      const show = (c: string) => {
        cur = c;
        big.textContent = c === '\u00a0' ? '␣' : c;
        info.textContent =
          c === '\u00a0'
            ? 'Space that never breaks a line (Ctrl+Shift+Space)'
            : c === '\u2009'
              ? 'Thin space, for a number and its unit'
              : `${nameOf(c)}${ok(c) ? '' : '. The PDF has no such character.'}`;
      };
      const insert = (c: string) => {
        put(c);
        const i = recent.indexOf(c);
        if (i >= 0) recent.splice(i, 1);
        recent.unshift(c);
        recent.length = Math.min(recent.length, 18);
        localStorage.setItem('symbols', JSON.stringify(recent));
        last();
      };
      const cell = (c: string) =>
        h(
          'button',
          {
            type: 'button',
            title: 'Double-click to insert',
            'aria-label': nameOf(c),
            onclick: (e: Event) => {
              grid.querySelector('.on')?.classList.remove('on');
              (e.currentTarget as HTMLElement).classList.add('on');
              show(c);
            },
            ondblclick: () => insert(c),
          },
          c === '\u00a0' ? '␣' : c === '\u2009' ? '' : c,
        );
      const last = () =>
        used.replaceChildren(
          ...(recent.length
            ? recent.map((c) =>
                h(
                  'button',
                  { type: 'button', title: 'Insert again', 'aria-label': nameOf(c), onclick: () => insert(c) },
                  c,
                ),
              )
            : [h('span', { class: 'hint' }, 'Symbols you use are kept here.')]),
        );
      const open = (i: number) => {
        [...tabs.children].forEach((b, k) => {
          b.classList.toggle('on', k === i);
          b.setAttribute('aria-selected', String(k === i));
        });
        grid.replaceChildren(...SYMBOLS[i][1].map(cell));
        localStorage.setItem('symbolPage', String(i));
        grid.scrollTop = 0;
        (grid.firstElementChild as HTMLElement).click();
      };
      SYMBOLS.forEach(([n], i) => tabs.append(h('button', { type: 'button', role: 'tab', onclick: () => open(i) }, n)));
      last();
      grid.addEventListener('keydown', (e) => {
        const b = [...grid.children] as HTMLElement[],
          k = b.indexOf(document.activeElement as HTMLElement);
        if (k < 0) return;
        const per = Math.max(1, Math.floor(grid.clientWidth / b[0].offsetWidth)),
          to = { ArrowRight: k + 1, ArrowLeft: k - 1, ArrowDown: k + per, ArrowUp: k - per }[e.key];
        if (to !== undefined) {
          e.preventDefault();
          if (b[to]) {
            b[to].focus();
            b[to].click();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          insert(cur);
        }
      });
      return {
        body: [
          tabs,
          h('div', { class: 'symwrap' }, grid, h('div', { class: 'symside' }, big, info)),
          h('div', { class: 'lab' }, 'Recently used'),
          used,
        ],
        actions: [plain('Close', close), primary('Insert', () => insert(cur))],
        onOpen: () => open(Math.min(SYMBOLS.length - 1, Number(localStorage.getItem('symbolPage')) || 0)),
      };
    },
    'symdlg',
  );
}
export const aboutText = (build: string, web: boolean, version = ''): HTMLElement[] => {
  const a = (t: string, u: string) => h('a', { href: u, target: '_blank', rel: 'noopener' }, t);
  const src = 'https://github.com/Zwl20085/TexPaper';
  return [
    h('p', {}, 'Editor for IEEE Transactions papers. ', `Version ${version ? `${version} (${build})` : build}`, '.'),
    h('p', {}, 'Your papers stay on this computer. Nothing you write is sent anywhere.'),
    h(
      'p',
      {},
      'Free software under the ',
      a('GNU AGPL, version 3 or later', `${src}/blob/main/LICENSE`),
      '. The ',
      a('source code', /^[0-9a-f]{7,}$/.test(build) ? `${src}/tree/${build}` : src),
      ' and the ',
      a('notices of the parts it uses', web ? './THIRD_PARTY_NOTICES.txt' : `${src}/blob/main/THIRD_PARTY.md`),
      ' are open to everybody. So are the ',
      a('sources of LaTeX and its engine', `${src}/tree/tex-sources`),
      '.',
    ),
    h('p', { class: 'hint' }, 'Not affiliated with or endorsed by IEEE or Microsoft.'),
  ];
};

/** What to paste into an AI agent, so that it can work on papers with the command inside this app. */
export const agentDialog = (a: Agent) =>
  modal(
    'Connect an AI agent',
    (close) => {
      const q = (s: string) => (/^[\w./:\\-]+$/.test(s) ? s : `"${s}"`),
        { command, args, env } = a;
      const field = (title: string, text: string) => {
        const b = h(
          'button',
          {
            type: 'button',
            class: 'plain',
            onclick: () =>
              void navigator.clipboard.writeText(text).then(() => {
                b.textContent = 'Copied';
                setTimeout(() => {
                  b.textContent = 'Copy';
                }, 1500);
              }),
          },
          'Copy',
        );
        return [
          h('h3', {}, title),
          h('pre', { class: 'log', style: 'white-space:pre-wrap;word-break:break-all;max-height:30vh' }, text),
          b,
        ];
      };
      return {
        body: [
          h(
            'p',
            {},
            'An AI agent on this computer can read your papers, change them, check them and export them. Its edits arrive as tracked changes under its own name, and you accept or reject them here. Save before you ask it for something: it works on the file.',
          ),
          ...field(
            'Claude Code: run this once in a terminal',
            `claude mcp add --scope user ${Object.entries(env)
              .map(([k, v]) => `--env ${k}=${v}`)
              .join(' ')} --transport stdio texpaper -- ${[command, ...args].map(q).join(' ')}`,
          ),
          ...field(
            'Claude Desktop, Cursor and others: add this to their MCP settings',
            JSON.stringify({ mcpServers: { texpaper: { command, args, env } } }, null, 2),
          ),
          ...(a.terminal ? field('Agents and scripts that use a terminal', `${q(a.terminal)} help`) : []),
          h(
            'p',
            { class: 'hint' },
            'The papers stay on this computer, but an agent sends what it reads to the company that runs it.',
          ),
        ],
        actions: [primary('Close', close)],
      };
    },
    'widedlg',
  );
