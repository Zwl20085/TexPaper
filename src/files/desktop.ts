import { unfinished } from '../ui/dom';
/** What the installed app adds to the page; `desk` is undefined in a browser. The other side is in desktop/. */
export interface Given {
  path: string;
  name: string;
  /** The paper in this app that the file belongs to, when nobody else changed the file. */ id: string;
  data: Uint8Array;
  error?: string;
  /** Nobody has written the file since this app did. */ own?: boolean;
  /** The paper in this app with that file, when somebody else wrote the file since. */ mine?: {
    id: string;
    sum: string;
    /** By the person's own "Don't save", and not because somebody else wrote. */ declined: boolean;
  } | null;
}
interface FileInfo {
  name: string;
  folder: string;
  sum: string;
  /** It was gone, and is written anew. */ again?: boolean;
  /** Not in its folder any more. */ gone?: boolean;
  /** The person has just chosen this file. */ fresh?: boolean;
  /** Why it could not be written. */ error?: string;
  /** Not written: somebody else wrote it at this moment. */ changed?: boolean;
}
interface Desk {
  user: string;
  version: string;
  first(): Promise<Given | null>;
  open(): Promise<Given | null>;
  dropped(f: File): Promise<Given | null>;
  adopt(id: string, path: string, sum: string): Promise<void>;
  current(id: string): Promise<FileInfo | null>;
  /** Asks when the file does not have the newest words. False: the person stays with this paper. */ leave(): Promise<boolean>;
  /** The name of the file of any paper, when it is still there. */ filed(
    id: string,
  ): Promise<{ name: string; sum: string } | null>;
  save(
    id: string,
    data: Uint8Array,
    sum: string,
    name: string,
    /** “beside”: under the new name in the folder of its present file. It asks only when that is not possible. */ as:
      boolean | 'beside',
  ): Promise<FileInfo | null>;
  /** What the title bar says. */ onTitle(f: (t: string) => void): void;
  /** The file was written by another program. */ onChanged(f: () => void): void;
  reread(id: string): Promise<Given | null>;
  agent(): Promise<Agent>;
  /** The backup file, beside the file of the paper `id`. */
  backup: {
    /** Nothing for a paper without a file. `away`: that folder takes no files, so it is one of the app. */ list(
      id: string,
    ): Promise<{ folder: string; away: boolean; files: string[] } | null>;
    size(id: string, name: string): Promise<number>;
    read(id: string, name: string, from: number, to: number): Promise<Uint8Array>;
    /** Says why it failed. */ append(id: string, name: string, from: number, data: Uint8Array): Promise<string>;
  };
  /** The files in the folder of the paper `id`; see attic.ts. */
  versions: {
    list(
      id: string,
    ): Promise<{ folder: string; open: string; files: { name: string; size: number; time: number }[] } | null>;
    read(id: string, name: string): Promise<Uint8Array>;
    add(id: string, name: string, was: string, data: Uint8Array): Promise<{ changed?: boolean; error?: string }>;
    bin(
      id: string,
      files: { name: string; sum: string }[],
    ): Promise<{ done: string[]; kept: { name: string; why: string }[] }>;
  };
  onAsk(f: (what: string) => unknown): void;
  /** Asks where to put it, and says how it went; nothing when the person cancels. */ export(
    data: Uint8Array,
    name: string,
  ): Promise<string>;
  update(): Promise<Update>;
  onUpdate(f: (u: Update) => void): void;
  restart(): Promise<void>;
  /** Brings this window in front of the others. */ front(): Promise<void>;
  /** A notification of the system, when the person is in another program. */ tell(
    kind: 'came' | 'clash' | 'exportFailed',
    name: string,
  ): Promise<void>;
}
export interface Agent {
  command: string;
  args: string[];
  env: Record<string, string>;
  /** The command for a terminal, in the installed app. */ terminal: string;
}
interface Update {
  ready: boolean;
  /** Being downloaded. */ coming: boolean;
  version: string;
}
export const desk = (globalThis as unknown as { desktop?: Desk }).desktop;
export const PAPER = 'texpaper';
export const isPaperFile = (n: string) => /\.(texpaper|zip|tex)$/i.test(n);
/** The same paper always gives the same bytes, so this tells whether a file is up to date. */
export const sumOf = async (b: Blob) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');

interface Page {
  /** The name of the paper when its newest words could not be stored. */ lost(): string;
  /** Shows whether the file has the newest words. */ check(): void;
  /** The hash of a paper in the app's store, as its file would have it. */ stored(id: string): Promise<string>;
  /** The window is about to close: what is still being recorded is put into the paper. */ closing(): Promise<unknown>;
  id(): string;
  zip(): Promise<Blob>;
  /** The hash that a file's paper has when this version of the app writes it. */ packed(f: File): Promise<string>;
  settle(): Promise<unknown>;
  restore(id: string): Promise<boolean>;
  open(f: File): Promise<void>;
  save(): Promise<boolean>;
  tell(t: string): void;
  badge: HTMLElement;
  /** Shows another version of the open paper in place, as one step to undo. With `base`, the version that both come from, only the changes since then come in, and those made here stay. */ swap(
    f: File,
    still: () => boolean,
    base?: File,
  ): Promise<Swapped>;
  ask(t: string, ...acts: [string, () => void][]): void;
}
/** “busy”: the paper changed meanwhile. “both”: the same block was changed on both sides. “kept”: done, and the paper has changes that the file does not have. */
export type Swapped = 'busy' | 'both' | 'bad' | 'done' | 'kept';
let page: Page;
/** The file as it was when the app last read or wrote it. */
/** Takes in what another program has written to the file. True when something came in. When both changed the same place, nothing happens, and saving asks. */
export let catchUp = async (): Promise<boolean> => false;
let base: { id: string; data: Blob } | null = null;
export const agreed = (id: string, data: Blob) => {
  base = { id, data };
};
/** A paper that comes back from the app's own store: its file is as it was left, unless somebody wrote it. */
export async function reopened(id: string) {
  const f = await desk?.current(id);
  if (!f || base?.id === id) return;
  const g = await desk!.reread(id);
  if (g?.own && page.id() === id && base?.id !== id) agreed(id, new Blob([g.data as BlobPart]));
}
export const exportTo = async (b: Blob, name: string) =>
  page.tell(await desk!.export(new Uint8Array(await b.arrayBuffer()), name));
/** The app's own version of a paper is on screen: says so when its file does not have all of it. */
export async function newest(id: string) {
  const f = await desk?.current(id),
    mine = f && !f.gone ? await sumOf(await page.zip()) : '';
  if (!f || f.gone || f.sum === mine) return;
  // Another version of the app may have written the same paper in other bytes. That is no change of the author.
  const g = await desk!.reread(id);
  if (
    g?.own &&
    !g.mine &&
    (await page.packed(new File([g.data as BlobPart], g.name)).catch(() => '')) === mine &&
    page.id() === id
  ) {
    await desk!.adopt(id, g.path, mine);
    await desk!.current(id);
    page.check();
    return;
  }
  page.ask(`This is your newest version. It has changes that are not in ${f.name}. Save puts them there.`, [
    'Show the file’s version',
    () => void showFile(),
  ]);
}
/** Opens a file so that Save goes back to it. */
export async function take(g: Given | null): Promise<boolean> {
  if (!g) return false;
  if (g.error) {
    page.tell(g.error);
    return false;
  }
  if (g.id && (await page.restore(g.id))) {
    await newest(g.id);
    return true;
  }
  if (!g.data) return false;
  const behind =
    !!g.mine &&
    (await page.stored(g.mine.id).then(
      (s) => !!s && s !== g.mine!.sum,
      () => false,
    ));
  const before = page.id();
  await page.open(new File([g.data as BlobPart], g.name));
  if (page.id() === before) return false;
  if (new RegExp(`\\.${PAPER}$`, 'i').test(g.name)) {
    agreed(page.id(), new Blob([g.data as BlobPart]));
    await desk!.adopt(page.id(), g.path, await sumOf(await page.zip()));
    await desk!.current(page.id());
    page.check();
  }
  if (behind)
    page.ask(
      g.mine!.declined
        ? `This is ${g.name} as it was saved. The changes that you did not save are still in the app.`
        : `${g.name} was changed by another program. Your own version has changes that are not in it.`,
      [
        'Open my version',
        () =>
          void desk!.leave().then(async (y) => {
            // Nobody else wrote the file, so Save may go back to it.
            if (!y || !(await page.restore(g.mine!.id))) return;
            if (g.mine!.declined) {
              await desk!.adopt(g.mine!.id, g.path, g.mine!.sum);
              await desk!.current(g.mine!.id);
            }
            page.check();
          }),
      ],
    );
  return true;
}
let showFile = async (): Promise<void> => {};
export function startDesk(p: Page) {
  page = p;
  if (!desk) return;
  desk.onAsk(async (what) => {
    if (what === 'state' && unfinished('This is not in the paper yet. Finish the box first, or cancel it.'))
      return { open: true };
    await page.closing();
    if (what === 'save') return page.save();
    await page.settle();
    if (page.lost()) await page.settle();
    const lost = page.lost();
    const f = await desk!.current(page.id());
    return {
      lost: !!lost,
      name: f?.name ?? lost,
      gone: !!f?.gone,
      dirty: !!f && (f.gone || f.sum !== (await sumOf(await page.zip()))),
    };
  });
  let run: Promise<unknown> = Promise.resolve(),
    waiting = false;
  const once = async (force: boolean, quiet: boolean): Promise<boolean | 'in'> => {
    await page.settle();
    const id = page.id(),
      f = await desk!.current(id),
      g = f && (await desk!.reread(id));
    if (!f || !g || (g.own && !force) || page.id() !== id) return true;
    const data = new Blob([g.data as BlobPart]),
      mine = await sumOf(await page.zip()),
      theirs = await sumOf(data);
    if (mine === theirs) {
      agreed(id, data);
      await desk!.adopt(id, g.path, mine);
      return true;
    }
    const ask = () => {
      if (!quiet) void desk!.tell('clash', g.name);
      if (!quiet)
        page.ask(
          `${g.name} was changed by another program, and you have changes here at the same place that are not in the file. Save asks before it replaces the other version.`,
          ['Show the file’s version', () => void reload(true)],
        );
      return true;
    };
    const old = !force && base?.id === id ? new File([base.data], g.name) : undefined;
    if (!old && !force && mine !== f.sum) return ask();
    let r = await page.swap(new File([data], g.name), () => page.id() === id, old);
    if (r === 'both') {
      if (mine !== f.sum) return ask();
      r = await page.swap(new File([data], g.name), () => page.id() === id);
    }
    if (r === 'busy') return page.id() !== id;
    if (r === 'bad') return true;
    agreed(id, data);
    await desk!.adopt(id, g.path, r === 'kept' ? theirs : await sumOf(await page.zip()));
    if (!quiet && !force) void desk!.tell('came', g.name);
    return 'in';
  };
  // One after the other. While the author is typing, it tries again.
  const queue = (force: boolean, quiet: boolean, tries: number): Promise<boolean> => {
    const p = run.then(async () => {
      waiting = false;
      for (let i = 0; i < tries; i++) {
        const r = await once(force, quiet);
        if (r) return r === 'in';
        await new Promise((ok) => setTimeout(ok, quiet ? 100 : 500));
      }
      return false;
    });
    run = p.catch(() => {});
    return p;
  };
  const reload = async (force: boolean) => {
    if (waiting && !force) return;
    waiting = true;
    await queue(force, false, 200);
  };
  catchUp = () => queue(false, true, 5).catch(() => false);
  showFile = () => reload(true);
  desk.onChanged(() => void reload(false).then(() => page.check()));
  const show = (u: Update) => {
    page.badge.hidden = !u.ready && !u.coming;
    (page.badge as HTMLButtonElement).disabled = !u.ready;
    page.badge.textContent = u.ready
      ? `Version ${u.version} is ready. Restart to use it`
      : `Getting version ${u.version}…`;
    page.badge.title = u.ready ? 'It is also put in place when you close the app.' : 'You can go on writing.';
  };
  page.badge.addEventListener('click', () => void desk!.restart());
  desk.onUpdate(show);
  void desk.update().then(show);
}
