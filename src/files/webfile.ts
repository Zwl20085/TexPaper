/** Files on the website: the browser gives a page a file that the person chose, and Save may go back to it. The installed app has desktop.ts instead. */
import { sumOf } from './desktop';
import { getSetting, setSetting } from './storage';

type Handle = FileSystemFileHandle & {
  queryPermission?(o: object): Promise<PermissionState>;
  requestPermission?(o: object): Promise<PermissionState>;
  remove?(): Promise<void>;
};
/** The file of a paper, and how it was when it was last read or written here. */
export interface Kept {
  handle: FileSystemFileHandle;
  time: number;
  sum: string;
}
interface Pickers {
  showSaveFilePicker?(o: object): Promise<FileSystemFileHandle>;
  showOpenFilePicker?(o: object): Promise<FileSystemFileHandle[]>;
}
const pickers = () => window as unknown as Pickers;
export const canPlace = () => !!pickers().showSaveFilePicker;

const slot = (id: string) => `file/${id}`;
export const fileFor = (id: string) => getSetting<Kept>(slot(id)).catch(() => undefined);
export const keepFile = (id: string, k: Kept | undefined) => setSetting(slot(id), k).catch(() => {});

/** Asks where a file goes. Null: the person cancelled. “none”: this browser cannot ask. Call it right after the click, since browsers do not let a page ask later. */
export async function askPlace(
  name: string,
  what: string,
  mime: string,
  near?: FileSystemFileHandle,
): Promise<FileSystemFileHandle | null | 'none'> {
  const ask = pickers().showSaveFilePicker;
  if (!ask) return 'none';
  try {
    return await ask.call(window, {
      suggestedName: name,
      ...(near ? { startIn: near } : { id: 'papers' }),
      types: [{ description: what, accept: { [mime]: [name.slice(name.lastIndexOf('.'))] } }],
    });
  } catch (e) {
    return (e as Error).name === 'AbortError' ? null : 'none';
  }
}

/** Asks for a paper to open. */
export async function askOpen(near?: FileSystemFileHandle): Promise<FileSystemFileHandle | null | 'none'> {
  const ask = pickers().showOpenFilePicker;
  if (!ask) return 'none';
  try {
    const [f] = await ask.call(window, {
      ...(near ? { startIn: near } : { id: 'papers' }),
      types: [
        {
          description: 'Papers',
          accept: {
            'application/zip': ['.texpaper', '.zip'],
            'application/x-tex': ['.tex'],
            'application/octet-stream': ['.paperbackup', '.texhistory'],
          },
        },
      ],
    });
    return f ?? null;
  } catch (e) {
    return (e as Error).name === 'AbortError' ? null : 'none';
  }
}

/** The file behind something dropped, where the browser tells. Call it while the drop is handled. */
export function droppedHandle(e: DragEvent, f: File): Promise<FileSystemFileHandle | undefined> {
  type Item = DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> };
  const all = [...(e.dataTransfer?.items ?? [])].map(
    (x) => (x as Item).getAsFileSystemHandle?.().catch(() => null) ?? null,
  );
  return Promise.all(all).then((l) =>
    l.find((x): x is FileSystemFileHandle => x?.kind === 'file' && x.name === f.name),
  );
}

/** Asks for leave to write, once in a visit. */
export async function mayWrite(h: Handle): Promise<boolean> {
  if (!h.requestPermission) return true;
  const o = { mode: 'readwrite' };
  return (await h.queryPermission?.(o)) === 'granted' || (await h.requestPermission(o)) === 'granted';
}
/** Somebody else has written the file since. */
export async function changedSince(k: Kept): Promise<boolean> {
  if (!k.sum) return false;
  const f = await k.handle.getFile();
  return f.lastModified !== k.time && (await sumOf(f)) !== k.sum;
}
export async function writeTo(h: FileSystemFileHandle, b: Blob): Promise<Kept> {
  const w = await h.createWritable();
  await w.write(b);
  await w.close();
  return { handle: h, time: (await h.getFile?.())?.lastModified ?? 0, sum: await sumOf(b) };
}
/** Choosing a new name makes an empty file at once. It goes again when nothing came of it. */
export async function dropEmpty(h: Handle) {
  try {
    if (!(await h.getFile()).size) await h.remove?.();
  } catch {
    /* it stays, empty */
  }
}
export const whyNot = (e: unknown) => {
  const n = (e as Error).name;
  return n === 'NoModificationAllowedError' || n === 'InvalidStateError'
    ? 'Another program is using it'
    : n === 'NotAllowedError'
      ? 'The browser was not allowed to write to it'
      : n === 'NotFoundError'
        ? 'It is no longer in its folder'
        : n === 'QuotaExceededError'
          ? 'The disk is full'
          : 'It could not be written';
};
