/** The boxes for what is filled in as fields: authors, references and biographies. */
import * as I from 'lucide';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import {
  buildPeople,
  buildRef,
  gradeText,
  GRADES,
  keysOf,
  letters,
  parsePeople,
  parseRef,
  REF_TYPES,
  trimmed,
  valueOf,
  type Person,
  type Ref,
  type RefType,
} from '../model/fields';
import { newOnes, readRefs, type Found, type Listed } from '../import/refread';
import { newId, schema } from '../model/schema';
import { h, icon, modal, plain, primary } from './dom';
import { drawLine, richField, type Rich } from './rich';

const asText = 'Edit as text on the page',
  small = (label: string, ic: I.IconNode, run: () => void, off = false) =>
    h(
      'button',
      { type: 'button', class: 'mini', title: label, 'aria-label': label, disabled: off, onclick: run },
      icon(ic, 16),
    );
const row = (label: string, field: HTMLElement) =>
  h('div', { class: 'bxrow' }, h('span', { class: 'flab' }, label), field);
const add = (d: { dataset: DOMStringMap }) => {
  delete d.dataset.edited;
};

/** Everybody in the author line. What is entered goes to the page at once with `put`, and the box stays until it is closed. */
export async function authorsBox(content: Fragment, put: (f: Fragment) => void): Promise<'text' | 'foot' | null> {
  let out: 'text' | 'foot' | null = null;
  const was = parsePeople(content);
  interface Row {
    from?: number;
    name: Rich;
    member: HTMLInputElement;
    old: Fragment;
    dom: HTMLElement;
  }
  let rows: Row[] = [];
  await modal(
    'Authors',
    (close, d) => {
      const memberOf = (r: Row) =>
          r.member.value.trim() === letters(r.old).trim() ? r.old : gradeText(r.member.value),
        list = h('div', { class: 'people' }),
        said = h('p', { class: 'hint', role: 'status' }),
        grades = h('datalist', { id: 'grades' }, ...GRADES.map((g) => h('option', { value: g })));
      const save = () => {
        put(
          buildPeople(
            was,
            rows.map((r): Person => ({ name: r.name.get(), member: memberOf(r), from: r.from })),
          ),
        );
        if (!fresh.name.get().size && !fresh.member.value) add(d);
      };
      const make = (name: Fragment, old: Fragment, from: number | undefined, enter: () => void): Row => {
        const f = richField('Name', name, { hint: 'First A. Author', enter }),
          member = h('input', {
            value: letters(old),
            placeholder: 'Member, IEEE',
            'aria-label': 'IEEE membership',
            autocomplete: 'off',
            onkeydown: (e: Event) => {
              if ((e as KeyboardEvent).key === 'Enter') {
                e.preventDefault();
                enter();
              }
            },
          });
        member.setAttribute('list', 'grades');
        return { from, name: f, member, old, dom: h('div', { class: 'person' }, f.dom, member) };
      };
      const line = (name: Fragment, old: Fragment, from?: number): Row => {
        const r: Row = make(name, old, from, () => {
            save();
            (rows[rows.indexOf(r) + 1] ?? fresh).name.focus();
          }),
          move = (by: number) => {
            const i = rows.indexOf(r);
            rows.splice(i, 1);
            rows.splice(i + by, 0, r);
            draw();
            save();
          };
        r.dom.append(
          small('Move up', I.ArrowUp, () => move(-1)),
          small('Move down', I.ArrowDown, () => move(1)),
          small('Remove', I.Trash2, () => {
            rows = rows.filter((x) => x !== r);
            r.name.destroy();
            draw();
            save();
            fresh.name.focus();
          }),
        );
        r.dom.addEventListener('focusout', (e) => {
          if (!r.dom.contains((e as FocusEvent).relatedTarget as Node) && rows.includes(r)) save();
        });
        return r;
      };
      const draw = () => {
        list.replaceChildren(...rows.map((r) => r.dom));
        rows.forEach((r, i) => {
          const [up, down] = r.dom.querySelectorAll<HTMLButtonElement>('.mini');
          up.disabled = !i;
          down.disabled = i === rows.length - 1;
        });
      };
      const insert = () => {
        const name = trimmed(fresh.name.get());
        if (!name.size) return fresh.name.focus();
        rows.push(line(name, gradeText(fresh.member.value)));
        fresh.name.set(Fragment.empty);
        fresh.member.value = '';
        draw();
        save();
        said.textContent = `${letters(name)} is on the page. Add the next one, or close the box.`;
        fresh.name.focus();
        list.scrollTop = list.scrollHeight;
      };
      const fresh = make(Fragment.empty, Fragment.empty, undefined, insert);
      fresh.dom.classList.add('fresh');
      fresh.dom.append(primary('Insert', insert));
      rows = was.list.map((p, i) => line(p.name, p.member, i));
      draw();
      // A name that was typed but not inserted yet is not thrown away.
      d.addEventListener('close', () => {
        if (trimmed(fresh.name.get()).size) insert();
        else save();
        for (const r of [...rows, fresh]) r.name.destroy();
      });
      return {
        body: [
          list,
          h('h3', {}, 'Add an author'),
          fresh.dom,
          said,
          h(
            'p',
            { class: 'hint' },
            'Commas and “and” are set for you. Departments and e-mail addresses go into the footnote on the first page. ',
            h(
              'button',
              {
                type: 'button',
                class: 'link',
                onclick: () => {
                  out = 'foot';
                  close();
                },
              },
              'Go to the footnote',
            ),
          ),
          grades,
        ],
        actions: [
          plain(asText, () => {
            out = 'text';
            close();
          }),
          h('span', { class: 'grow' }),
          plain('Close', close),
        ],
        onOpen: () => (rows[0] ?? fresh).name.focus(),
      };
    },
    'fieldbox',
  );
  return out;
}

const LABEL: Record<string, string> = {
  author: 'Authors',
  title: 'Title',
  journal: 'Journal',
  booktitle: 'Conference',
  place: 'City and country',
  edition: 'Edition',
  publisher: 'City: Publisher',
  thesis: 'Kind of thesis',
  school: 'Department, university, city',
  volume: 'Volume',
  number: 'Number',
  pages: 'Pages',
  date: 'Date',
  doi: 'DOI',
  url: 'Web address',
  text: 'Reference',
};
const HINT: Record<string, string> = {
  author: 'A. B. Author, C. Author, and D. Author',
  journal: 'IEEE Trans. Power Electron.',
  booktitle: 'Proc. IEEE Energy Convers. Congr. Expo.',
  place: 'Detroit, MI, USA',
  edition: '2nd',
  publisher: 'Hoboken, NJ, USA: Wiley',
  thesis: 'Ph.D. dissertation',
  volume: '35',
  number: '4',
  pages: '100–110',
  date: 'Apr. 2024',
  doi: '10.1109/…',
  url: 'https://…',
};
/** The fields of one reference, with a line below that shows how it will read. */
function refForm(content: Fragment, enter: () => void) {
  let r: Ref = parseRef(content),
    type: RefType = r.type;
  let fields = new Map<string, Rich>();
  const kept = new Map<string, Fragment>();
  const grid = h('div', { class: 'refgrid' }),
    show = h('div', { class: 'refprev', 'aria-live': 'polite' }),
    kind = h(
      'select',
      {
        'aria-label': 'Kind',
        onchange: () => {
          for (const [k, f] of fields) kept.set(k, f.get());
          if (type === 'text')
            kept.set(
              'title',
              trimmed(kept.get('title') ?? Fragment.empty).size ? kept.get('title')! : kept.get('text')!,
            );
          else if (kind.value === 'text') kept.set('text', value());
          type = kind.value as RefType;
          draw();
        },
      },
      ...REF_TYPES.map(([k, l]) => h('option', { value: k }, l)),
    );
  const value = () => buildRef(r, new Map([...fields].map(([k, f]) => [k, f.get()])), type),
    preview = () => show.replaceChildren(drawLine(value()));
  const draw = () => {
    for (const f of fields.values()) f.destroy();
    kind.value = type;
    fields = new Map(
      keysOf(type, r).map((k) => [
        k,
        richField(LABEL[k] ?? 'Also', kept.get(k) ?? valueOf(r, k), {
          hint: HINT[k] ?? '',
          long: k === 'text',
          enter,
          change: preview,
        }),
      ]),
    );
    grid.replaceChildren(
      row('Kind', kind),
      ...[...fields].map(([k, f]) => {
        const e = row(k === 'journal' && type === 'web' ? 'Published by' : (LABEL[k] ?? 'Also'), f.dom);
        if (/^(volume|number|pages|date)$/.test(k)) e.classList.add('half');
        return e;
      }),
    );
    preview();
  };
  draw();
  return {
    body: [grid, h('div', { class: 'lab' }, 'Preview'), show],
    value,
    focus: () => fields.get(type === 'text' ? 'text' : 'author')?.focus(),
    set: (f: Fragment) => {
      r = parseRef(f);
      if (f.size) type = r.type;
      kept.clear();
      draw();
    },
    destroy: () => {
      for (const f of fields.values()) f.destroy();
    },
  };
}
/** A reference that is in the list. */
export async function refBox(
  content: Fragment,
  no: string,
  cited: number,
): Promise<{ content: Fragment } | 'text' | 'delete' | 'more' | null> {
  let out: { content: Fragment } | 'text' | 'delete' | 'more' | null = null;
  await modal(
    no ? `Reference [${no}]` : 'Reference',
    (close, d) => {
      const ok = () => {
          out = { content: form.value() };
          close();
        },
        form = refForm(content, ok),
        go = (x: 'text' | 'delete' | 'more') => () => {
          out = x;
          close();
        };
      d.addEventListener('close', form.destroy);
      const code = h('textarea', {
          rows: 4,
          spellcheck: false,
          placeholder: '@article{…}, RIS, or a reference in another style',
          'aria-label': 'Paste to fill in',
        }),
        bad = h('p', { class: 'hint' });
      code.addEventListener('input', () => {
        const f = readRefs(code.value)[0];
        if (!f) return;
        form.set(f.node.content);
        bad.textContent = f.known
          ? 'The fields are filled in. Check them, then save.'
          : 'This style is not known, so it stays one text.';
      });
      return {
        body: [
          ...form.body,
          h('details', { class: 'fillin' }, h('summary', {}, 'Fill in from BibTeX or a copied reference'), code, bad),
          h(
            'p',
            { class: 'hint' },
            cited ? `Cited ${cited === 1 ? 'once' : `${cited} times`} in the text. ` : 'Not cited in the text yet. ',
          ),
        ],
        actions: [
          plain('Delete', go('delete')),
          plain(asText, go('text')),
          plain('Add more…', go('more')),
          h('span', { class: 'grow' }),
          plain('Cancel', close),
          primary('Save', ok),
        ],
        onOpen: form.focus,
      };
    },
    'fieldbox',
  );
  return out;
}
/** New references: several pasted at once, or one filled in by hand. Stays open after Insert. `put` adds them to the paper and gives their numbers. */
export async function addRefsBox(
  have: () => Listed[],
  put: (l: PMNode[]) => void,
  look: (id: string) => { no: string; content: Fragment } | null,
  edit: (id: string) => Promise<void>,
): Promise<void> {
  const seen: { id: string; known: boolean }[] = [];
  await modal(
    'Add references',
    (close, d) => {
      const ta = h('textarea', {
          rows: 7,
          spellcheck: false,
          placeholder: '@article{…}, RIS, EndNote, or references copied from a paper, Google Scholar or CNKI',
          'aria-label': 'New references',
        }),
        found = h('p', { class: 'hint', role: 'status' }),
        list = h('div', { class: 'added' });
      const tell = (s: string, err = false) => {
          found.textContent = s;
          found.classList.toggle('err', err);
        },
        HOW = 'Paste as many as you like. They are taken apart and set in IEEE style.';
      tell(HOW);
      const draw = () =>
        list.replaceChildren(
          ...seen
            .map((x) => {
              const l = look(x.id);
              if (!l) return null;
              const t = h('span', {});
              t.append(drawLine(l.content));
              return h(
                'button',
                {
                  type: 'button',
                  class: 'pick',
                  title: 'Click to change',
                  onclick: () =>
                    void edit(x.id).then(() => {
                      const now = look(x.id);
                      if (now) x.known = parseRef(now.content).type !== 'text';
                      draw();
                    }),
                },
                h('b', {}, l.no ? `[${l.no}]` : 'new'),
                h(
                  'span',
                  {},
                  t,
                  !x.known &&
                    h('small', { class: 'warn' }, 'Style not known, kept as it was. Click to fill in the fields.'),
                ),
              );
            })
            .filter((x) => !!x),
        );
      const take = (l: Found[]) => {
        const { add: fresh, twice } = newOnes(l, have());
        if (fresh.length) put(fresh.map((f) => f.node));
        seen.unshift(...fresh.map((f) => ({ id: f.node.attrs.id as string, known: f.known })));
        draw();
        list.scrollTop = 0;
        const odd = fresh.filter((f) => !f.known).length;
        tell(
          `${fresh.length} added${twice ? `, ${twice} already in the list` : ''}${odd ? `, ${odd} kept as plain text` : ''}. Add more, or close the box.`,
        );
        add(d);
      };
      const form = refForm(Fragment.empty, () => insert());
      let hand = false;
      d.addEventListener('close', form.destroy);
      const insert = () => {
        if (hand) {
          const c = form.value();
          if (!c.size) return form.focus();
          take([{ node: schema.nodes.bibitem.create({ id: newId('ref') }, c), known: true }]);
          form.set(Fragment.empty);
          return form.focus();
        }
        const s = ta.value.trim();
        if (!s) return ta.focus();
        if (
          s
            .split(/\s+/)
            .every((w) => /^(?:doi:?|(?:doi:)?(?:https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\/\S+)$/i.test(w))
        )
          return tell(
            'A DOI alone does not say the authors and the title. Open its page and copy the BibTeX or the citation.',
            true,
          );
        const l = readRefs(s);
        if (!l.length) return tell('That could not be read. Check the braces.', true);
        take(l);
        ta.value = '';
        ta.focus();
      };
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          insert();
        }
      });
      ta.addEventListener('input', () => {
        const l = ta.value.trim() ? readRefs(ta.value) : [],
          odd = l.filter((f) => !f.known).length;
        tell(
          l.length
            ? `${l.length} reference${l.length > 1 ? 's' : ''} found${odd ? `, ${odd} in a style that is not known` : ''}.`
            : HOW,
        );
      });
      const paste = h('div', {}, ta),
        fill = h('div', { hidden: true }, ...form.body),
        tabs = h('div', { class: 'symtabs', role: 'tablist' }),
        turn = (x: boolean) => {
          hand = x;
          paste.hidden = x;
          fill.hidden = !x;
          [...tabs.children].forEach((b, i) => {
            b.classList.toggle('on', !!i === x);
            b.setAttribute('aria-selected', String(!!i === x));
          });
          if (d.open) (x ? form : ta).focus();
        };
      tabs.append(
        h('button', { type: 'button', role: 'tab', onclick: () => turn(false) }, 'Paste several'),
        h('button', { type: 'button', role: 'tab', onclick: () => turn(true) }, 'Fill in one'),
      );
      turn(false);
      return {
        body: [tabs, paste, fill, found, list],
        actions: [plain('Close', close), primary('Insert', insert)],
        onOpen: () => ta.focus(),
      };
    },
    'fieldbox',
  );
}
/** An author biography. `photo` gives the address of a picture, `pick` asks for a new one. */
export async function bioBox(
  name: Fragment,
  text: Fragment,
  photo: string,
  url: (p: string) => string,
  pick: () => Promise<string>,
): Promise<{ name: Fragment; text: Fragment; photo: string } | 'text' | 'delete' | null> {
  let out: { name: Fragment; text: Fragment; photo: string } | 'text' | 'delete' | null = null;
  await modal(
    'Author biography',
    (close, d) => {
      const ok = () => {
          out = { name: trimmed(a.get()), text: trimmed(b.get()), photo };
          close();
        },
        a = richField('Name', name, { hint: 'First A. Author', enter: ok }),
        b = richField('Biography', text, {
          hint: '(Member, IEEE) received the B.Eng. degree …',
          long: true,
          enter: ok,
        });
      d.addEventListener('close', () => {
        a.destroy();
        b.destroy();
      });
      const img = h('img', { alt: 'Photo' }),
        off = plain('Remove photo', () => {
          photo = '';
          d.dataset.edited = '1';
          draw();
        }),
        change = plain(
          '',
          () =>
            void pick().then((p) => {
              if (p) {
                photo = p;
                d.dataset.edited = '1';
                draw();
              }
            }),
        ),
        draw = () => {
          img.hidden = off.hidden = !photo;
          if (photo) img.src = url(photo);
          change.textContent = photo ? 'Change photo…' : 'Add photo…';
        };
      draw();
      return {
        body: [
          h(
            'div',
            { class: 'biobox' },
            h('div', { class: 'biopic' }, img, change, off),
            h('div', {}, row('Name', a.dom), row('Biography', b.dom)),
          ),
        ],
        actions: [
          plain('Delete', () => {
            out = 'delete';
            close();
          }),
          plain(asText, () => {
            out = 'text';
            close();
          }),
          h('span', { class: 'grow' }),
          plain('Cancel', close),
          primary('Save', ok),
        ],
        onOpen: a.focus,
      };
    },
    'fieldbox',
  );
  return out;
}
