import type { Node as PMNode } from 'prosemirror-model';
import { type Known, readName, sameTitle } from '../files/academic';
import { Assets, type Asset } from '../files/assets';
import { Attic, shaOf } from '../files/attic';
import { readBackup, thin, type Point } from '../files/backup';
import { desk } from '../files/desktop';
import { openFile } from '../files/storage';
import { gather, historyName, isHistory, type Item, proof, sort, type Source } from '../files/tidy';
import { h, modal, plain, primary, toast } from './dom';

export const mb = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`
      : `${Math.max(1, Math.round(n / 1e3))} KB`;
const many = (n: number, a = 'version') => `${n} ${a}${n === 1 ? '' : 's'}`,
  BIN = /Win/.test(navigator.platform) ? 'Recycle Bin' : /Mac/.test(navigator.platform) ? 'Bin' : 'trash';
export interface TidyHost {
  id: string;
  last: Known | null;
  sources(title: string): Promise<Source[]>;
  pick(): Promise<File[]>;
  download(b: Blob, name: string): void;
}

/** Puts old versions into one file. In the installed app they are found by themselves; a browser has to be shown them. The files stay until the person says otherwise. */
export async function tidyDialog(host: TidyHost): Promise<void> {
  let title = host.last?.title ?? '',
    files: Item[] = [],
    open = '',
    folder = '',
    had: File | null = null;
  if (desk) {
    if (!title)
      return void toast(
        'Old versions are found by the names that Academic Save gives. Save this paper with it first.',
        9000,
      );
    const l = await desk.versions.list(host.id);
    if (!l) return void toast('This paper is not in a file yet, so it has no folder to look in. Save it first.', 9000);
    open = l.open;
    folder = l.folder;
    files = l.files.map((f) => ({ ...f, read: () => desk!.versions.read(host.id, f.name) }));
  } else {
    const got = await host.pick();
    if (!got.length) return;
    had = got.find((f) => isHistory(f.name)) ?? null;
    files = got.map((f) => ({
      name: f.name,
      size: f.size,
      time: f.lastModified,
      read: async () => new Uint8Array(await f.arrayBuffer()),
    }));
    const first =
      files
        .map((f) => readName(f.name.replace(/\.texpaper$/i, '')))
        .find((k) => k && (!title || sameTitle(k.title, title))) ??
      files.map((f) => readName(f.name.replace(/\.texpaper$/i, ''))).find((k) => k);
    if (!first) return void toast('None of these files has a name like 261229-PMSM loss model-v1-ZWT.', 9000);
    title = first.title;
  }
  const { old, stay } = sort(files, title, open, host.last && sameTitle(host.last.title, title) ? host.last.v : -1),
    name = historyName(title),
    there = files.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (!old.length)
    return void toast(
      desk
        ? `There is no older version of “${title}” in ${folder}.`
        : 'There is nothing to put together: the newest version stays a file of its own.',
      9000,
    );
  await modal(
    'Tidy old versions',
    (close, dlg) => {
      const picks = old.map((f) => ({
          f,
          on: h('input', { type: 'checkbox', checked: true, onchange: () => draw() }),
        })),
        small = h('input', { type: 'checkbox', checked: true }),
        say = h('p', { class: 'hint', role: 'status' }),
        chosen = () => picks.filter((p) => p.on.checked).map((p) => p.f);
      const row = (box: Node, f: Item, t: string) =>
        h('label', { class: 'told' }, box, h('span', {}, f.name.replace(/\.texpaper$/i, '')), h('small', {}, t));
      const body = h('div', {}),
        foot = h('div', { class: 'tfoot' });
      let busy = false;
      dlg.addEventListener('cancel', (e) => {
        if (busy) e.preventDefault();
      });
      dlg.addEventListener('close', () => {
        gone = true;
      });
      let gone = false;
      const go = primary('', () => void merge()),
        draw = () => {
          const c = chosen();
          go.textContent = `Put ${many(c.length)} together`;
          go.disabled = !c.length;
        };
      body.append(
        h(
          'p',
          {},
          `These become one file, ${name}. Each picture is kept in it only once, and every version can be taken out again exactly as it was.`,
        ),
        h(
          'div',
          { class: 'tlist' },
          ...picks.map((p) => row(p.on, p.f, mb(p.f.size))),
          ...stay.map((f) =>
            row(
              h('input', { type: 'checkbox', disabled: true }),
              f,
              f.name === open ? 'open now, stays as it is' : 'newest, stays as it is',
            ),
          ),
        ),
        h(
          'label',
          { class: 'tsmall' },
          small,
          h(
            'span',
            {},
            h('b', {}, 'With the small versions in between'),
            h(
              'small',
              {},
              'As far as this computer has recorded them. They are for you, so send others only the paper file, not this one.',
            ),
          ),
        ),
      );
      foot.append(plain('Cancel', close), go);
      draw();
      const end = (...x: (Node | string)[]) => {
        busy = false;
        say.textContent = '';
        body.replaceChildren(...x);
      };
      const fail = (t: string) => {
        end(h('p', { class: 'err', role: 'alert' }, t), h('p', {}, 'Your version files were not touched.'));
        foot.replaceChildren(primary('Close', close));
      };
      async function merge() {
        const c = chosen(),
          before = c.reduce((n, f) => n + f.size, 0);
        busy = true;
        foot.replaceChildren();
        body.inert = true;
        const step = (t: string) => {
          say.textContent = t;
        };
        try {
          const was = desk ? there && (await there.read()) : had && new Uint8Array(await had.arrayBuffer()),
            a = was ? await Attic.open(new Blob([was as BlobPart])) : Attic.start(title);
          if (was && !sameTitle(a.title, title)) return fail(`${name} belongs to another paper.`);
          const shas = await gather(a, c, small.checked ? await host.sources(title) : [], small.checked, step),
            all = [...new Set(shas.values())];
          let whole = a.whole();
          // First the whole file is made and tried out, then it is written, and then what was written is read again and tried out.
          let bad = await proof(whole, all, step);
          if (bad) return fail(`The history file was not written: ${bad}.`);
          const smalls = a
              .list()
              .filter((v) => all.includes(v.sha))
              .reduce((n, v) => n + v.small, 0),
            size = (n: number) =>
              h(
                'p',
                {},
                `${many(c.length)}, ${mb(before)} as single files. The history file takes ${mb(n)} and holds ${many(a.list().length)}${smalls ? `, with ${many(smalls, 'small version')} under ${c.length === 1 ? 'it' : 'them'}` : ''}.`,
              );
          if (!desk) {
            const save = primary(
              'Save the history file…',
              () =>
                void (async () => {
                  type P = (o: object) => Promise<FileSystemFileHandle>;
                  const picker = (window as unknown as { showSaveFilePicker?: P }).showSaveFilePicker,
                    stays =
                      'The version files stay where they are. Once you have the history file in a safe place, you can delete the old ones yourself.';
                  if (!picker) {
                    host.download(whole, name);
                    end(size(whole.size), h('p', {}, `It went to your downloads folder. ${stays}`));
                    return foot.replaceChildren(primary('Close', close));
                  }
                  try {
                    const f = await picker({
                        suggestedName: name,
                        types: [
                          {
                            description: 'History of a paper',
                            accept: { 'application/octet-stream': ['.texhistory'] },
                          },
                        ],
                      }),
                      w = await f.createWritable();
                    await w.write(whole);
                    await w.close();
                    const bad = await proof(await f.getFile(), all, step);
                    if (bad) return fail(`Something went wrong while writing: ${bad}.`);
                    end(
                      size(whole.size),
                      h('p', {}, `Saved to ${f.name}, and every version in it was restored as a test. ${stays}`),
                    );
                    foot.replaceChildren(primary('Close', close));
                  } catch (e) {
                    if ((e as Error).name !== 'AbortError')
                      fail(`The history file was not written: ${(e as Error).message}.`);
                  }
                })(),
            );
            end(
              size(whole.size),
              h('p', {}, 'Every version was restored from it as a test, and is exactly as before.'),
            );
            return foot.replaceChildren(plain('Cancel', close), save);
          }
          const more = a.fresh();
          if (more.size) {
            step('Writing the history file…');
            const r = await desk.versions.add(
              host.id,
              there?.name ?? name,
              was ? await shaOf(was) : '',
              new Uint8Array(await more.arrayBuffer()),
            );
            if (r.error || r.changed)
              return fail(r.error ?? 'The history file was changed by another program at this moment. Try again.');
          }
          whole = new Blob([(await desk.versions.read(host.id, there?.name ?? name)) as BlobPart]);
          bad = await proof(whole, all, step);
          if (bad) return fail(`Something went wrong while writing: ${bad}.`);
          end(
            size(whole.size),
            h('p', {}, `It is in ${folder}. Every version was restored from it as a test, and is exactly as before.`),
            h(
              'p',
              {},
              h(
                'b',
                {},
                `The ${c.length === 1 ? 'old file is' : `${c.length} old files are`} still there. Move ${c.length === 1 ? 'it' : 'them'} to the ${BIN}?`,
              ),
            ),
          );
          foot.replaceChildren(
            plain(
              `Move to the ${BIN}`,
              () =>
                void (async () => {
                  busy = true;
                  foot.replaceChildren();
                  const r = await desk!.versions.bin(
                    host.id,
                    c.map((f) => ({ name: f.name, sum: shas.get(f.name)! })),
                  );
                  end(
                    h(
                      'p',
                      {},
                      r.done.length
                        ? `${many(r.done.length, 'file')} moved to the ${BIN}. The space is free once you empty it.`
                        : 'No file was moved.',
                    ),
                    ...(r.kept.length
                      ? [
                          h('p', {}, 'These stay in the folder:'),
                          h('ul', {}, ...r.kept.map((k) => h('li', {}, `${k.name}: ${k.why}`))),
                        ]
                      : []),
                  );
                  foot.replaceChildren(primary('Close', close));
                })().catch((e: Error) => fail(e.message)),
            ),
            primary('Keep the files', close),
          );
        } catch (e) {
          if (!gone) fail(`That did not work: ${(e as Error).message}`);
        } finally {
          busy = false;
          body.inert = false;
        }
      }
      return { body: [body, say], actions: [foot] };
    },
    'tdlg',
  );
}

export interface Taken {
  name: string;
  time: number;
  assets: Asset[];
  /** The file of a big version. */ file?: Uint8Array;
  /** That file goes to disk as it is. */ save?: Uint8Array;
  /** A small version. */ doc?: PMNode;
}
/** Shows the versions in a history file: the big ones, and under each the small ones that led to it. */
export async function historyDialog(
  f: File,
  show: (at: HTMLElement, doc: PMNode | null, box: Assets) => void,
): Promise<Taken | null> {
  let a: Attic;
  try {
    a = await Attic.open(f);
  } catch (e) {
    toast(`${f.name} could not be read: ${(e as Error).message}`, 9000);
    return null;
  }
  const list = a.list().sort((x, y) => (readName(y.name)?.v ?? 0) - (readName(x.name)?.v ?? 0) || y.time - x.time);
  if (!list.length) {
    toast(`${f.name} holds no version that can be read.`, 8000);
    return null;
  }
  let now: Taken | null = null,
    out: Taken | null = null,
    box = new Assets(),
    turn = 0;
  const when = (t: number) =>
    new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  await modal(
    `Old versions of ${a.title || 'a paper'}`,
    (close) => {
      const names = h('div', { class: 'vlist', role: 'listbox', 'aria-label': 'Versions' }),
        page = h('div', { class: 'page web vpage' }),
        note = h('div', { class: 'hint' }),
        use = primary('Open this version', () => {
          out = now;
          if (out) close();
        }),
        save = plain('Save as a file…', () => {
          if (now?.file) {
            out = { ...now, save: now.file };
            close();
          }
        });
      const go = async (
        btn: HTMLElement,
        label: string,
        get: (b: Assets) => Promise<{ doc: PMNode; taken: Taken }>,
      ) => {
        const my = ++turn;
        names.querySelector('.on')?.classList.remove('on');
        btn.classList.add('on');
        now = null;
        use.disabled = save.disabled = true;
        note.textContent = 'Building this version…';
        const b = new Assets();
        try {
          const r = await get(b);
          if (my !== turn) return;
          show(page, r.doc, b);
          box.clear();
          box = b;
          now = r.taken;
          use.disabled = false;
          save.disabled = !now.file;
          note.textContent = label;
        } catch (e) {
          if (my === turn) {
            show(page, null, b);
            note.textContent = `This version cannot be shown: ${(e as Error).message}`;
          }
        }
      };
      const rows = list.map((v) => {
        const r = h(
          'button',
          {
            type: 'button',
            class: 'pick v vbig',
            onclick: () =>
              void go(r, `${v.name} · ${when(v.time)}`, async (b) => {
                const d = await a.restore(v.sha),
                  { doc } = await openFile(new File([d as BlobPart], `${v.name}.texpaper`), b);
                return { doc, taken: { name: v.name, time: v.time, file: d, assets: [] } };
              }),
          },
          h('b', {}, `v${readName(v.name)?.v ?? '?'}`),
          h('span', {}, v.name),
        );
        names.append(r);
        if (v.small) {
          const under = h('div', { class: 'vsmall', hidden: true });
          let read = false;
          const more = h(
            'button',
            {
              type: 'button',
              class: 'vmore',
              'aria-expanded': 'false',
              onclick: () => {
                under.hidden = !under.hidden;
                more.setAttribute('aria-expanded', String(!under.hidden));
                if (read) return;
                read = true;
                void a
                  .small(v.sha)
                  .then((s) => {
                    for (const p of thin(readBackup(s!.text).points).reverse()) {
                      const t = p.added.trim(),
                        b = h(
                          'button',
                          {
                            type: 'button',
                            class: 'pick v',
                            onclick: () =>
                              void go(b, `${v.name} · ${when(p.t)}${p.who ? ` · ${p.who}` : ''}`, (x) => small(p, x)),
                          },
                          h('b', {}, when(p.t)),
                          h(
                            'span',
                            {},
                            t
                              ? `“${t.slice(0, 60)}”`
                              : p.removed
                                ? `${p.removed} characters removed`
                                : 'The state it began with',
                          ),
                        );
                      under.append(b);
                    }
                    const small = async (p: Point, x: Assets) => {
                      for (const q of s!.assets) x.put(q);
                      const doc = await p.doc();
                      return { doc, taken: { name: v.name, time: p.t, doc, assets: s!.assets } };
                    };
                  })
                  .catch((e: Error) => {
                    under.append(h('p', { class: 'err' }, e.message));
                  });
              },
            },
            many(v.small, 'small version'),
          );
          names.append(more, under);
        }
        return r;
      });
      return {
        body: [
          h(
            'div',
            { class: 'vwrap' },
            h(
              'div',
              { class: 'vleft' },
              a.broken
                ? h('p', { class: 'err' }, 'A part of this file is damaged. What can still be restored is listed.')
                : null,
              names,
            ),
            h('div', { class: 'vright' }, note, page),
          ),
        ],
        actions: [save, plain('Cancel', close), use],
        onOpen: () => rows[0].click(),
      };
    },
    'vdlg',
  );
  box.clear();
  return out;
}
