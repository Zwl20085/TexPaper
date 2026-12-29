/** What the installed app adds to the page; `desk` is undefined in a browser. The other side is in desktop/. */
export interface Given { path: string; name: string; /** The paper in this app that the file belongs to, when nobody else changed the file. */ id: string; data: Uint8Array; error?: string }
interface FileInfo { name: string; folder: string; sum: string; /** The person has just chosen this file. */ fresh?: boolean; /** Why it could not be written. */ error?: string }
interface Desk {
  user: string; version: string;
  first(): Promise<Given | null>; open(): Promise<Given | null>; dropped(f: File): Promise<Given | null>;
  adopt(id: string, path: string, sum: string): Promise<void>; current(id: string): Promise<FileInfo | null>;
  save(id: string, data: Uint8Array, sum: string, name: string, as: boolean): Promise<FileInfo | null>;
  /** The file was written by another program. */ onChanged(f: () => void): void; reread(id: string): Promise<Given | null>; agent(): Promise<Agent>;
  onAsk(f: (what: string) => unknown): void; /** Asks where to put it, and says how it went; nothing when the person cancels. */ export(data: Uint8Array, name: string): Promise<string>; update(): Promise<Update>; onUpdate(f: (u: Update) => void): void; restart(): Promise<void>; /** Brings this window in front of the others. */ front(): Promise<void>;
}
export interface Agent { command: string; args: string[]; env: Record<string, string>; /** The command for a terminal, in the installed app. */ terminal: string }
interface Update { ready: boolean; version: string }
export const desk = (window as unknown as { desktop?: Desk }).desktop;
export const PAPER = 'texpaper';
export const isPaperFile = (n: string) => /\.(texpaper|zip|tex)$/i.test(n);
/** The same paper always gives the same bytes, so this tells whether a file is up to date. */
export const sumOf = async (b: Blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('');

interface Page { id(): string; zip(): Promise<Blob>; settle(): Promise<unknown>; restore(id: string): Promise<boolean>; open(f: File): Promise<void>; save(): Promise<boolean>; tell(t: string): void; badge: HTMLElement; /** Shows another version of the open paper in place, as one step to undo. False when it cannot. */ swap(f: File, still: () => boolean): Promise<boolean>; ask(t: string, ...acts: [string, () => void][]): void }
let page: Page;
export const exportTo = async (b: Blob, name: string) => page.tell(await desk!.export(new Uint8Array(await b.arrayBuffer()), name));
/** Opens a file so that Save goes back to it. */
export async function take(g: Given | null): Promise<boolean> {
  if (!g) return false; if (g.error) { page.tell(g.error); return false; }
  if (g.id && await page.restore(g.id)) return true; if (!g.data) return false;
  const before = page.id(); await page.open(new File([g.data as BlobPart], g.name)); if (page.id() === before) return false;
  if (new RegExp(`\\.${PAPER}$`, 'i').test(g.name)) { await desk!.adopt(page.id(), g.path, await sumOf(await page.zip())); await desk!.current(page.id()); } return true;
}
export function startDesk(p: Page) {
  page = p; if (!desk) return;
  desk.onAsk(async (what) => {
    if (what === 'save') return page.save(); await page.settle(); const f = await desk!.current(page.id()); return { name: f?.name ?? '', dirty: !!f && f.sum !== await sumOf(await page.zip()) };
  });
  let busy = false; const reload = async (force: boolean) => {
    if (busy) return; busy = true; try {
      await page.settle(); const id = page.id(), f = await desk!.current(id), g = f && await desk!.reread(id); if (!f || !g || page.id() !== id) return; const mine = await sumOf(await page.zip()), theirs = await sumOf(new Blob([g.data as BlobPart]));
      if (mine === theirs) return void await desk!.adopt(id, g.path, mine);
      if (!force && mine !== f.sum) return page.ask(`${g.name} was changed by another program, and you have changes here that are not in the file. Save asks before it replaces the other version.`, ['Show the file’s version', () => void reload(true)]);
      const was = page.id(); if (!(await page.swap(new File([g.data as BlobPart], g.name), () => page.id() === was))) return; await desk!.adopt(id, g.path, await sumOf(await page.zip()));
    } finally { busy = false; }
  };
  desk.onChanged(() => void reload(false));
  const show = (u: Update) => { page.badge.hidden = !u.ready; page.badge.textContent = `Version ${u.version} is ready. Restart to use it`; page.badge.title = 'It is also put in place when you close the app.'; };
  page.badge.addEventListener('click', () => void desk!.restart()); desk.onUpdate(show); void desk.update().then(show);
}
