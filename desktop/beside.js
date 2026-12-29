// What lies beside a paper: its backup file and its old versions. No Electron in here, so plain Node can test it.
import { constants, createReadStream } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { copyFile, mkdir, open, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { locked } from './lock.js';

const kinds = { backup: /\.paperbackup$/i, version: /\.(texpaper|texhistory)$/i, history: /\.texhistory$/i };
/** The page names files only by their name, and only of one kind. */
const at = (dir, name, kind) => {
  if (
    typeof name !== 'string' ||
    !name ||
    path.basename(name) !== name ||
    name.startsWith('.') ||
    /[\\/]/.test(name) ||
    !kinds[kind].test(name)
  )
    throw new Error('not allowed');
  return path.join(dir, name);
};
const none = (e) => {
  if (e.code === 'ENOENT') return null;
  throw e;
};
export const sumFile = (p) =>
  new Promise((ok, no) => {
    const h = createHash('sha256');
    createReadStream(p)
      .on('data', (d) => h.update(d))
      .on('error', no)
      .on('end', () => ok(h.digest('hex')));
  });
/** True when it takes files. Asking for the rights is not enough: Windows and network drives answer too kindly. */
async function takes(dir) {
  const p = path.join(dir, `~texpaper.${randomBytes(3).toString('hex')}.tmp`);
  try {
    await writeFile(p, '');
    return true;
  } catch {
    return false;
  } finally {
    await unlink(p).catch(() => {});
  }
}

/** The backup of a paper lies in the folder of its file. When nothing can be written there, it goes into `spare`, a folder of the app. */
export class Backups {
  constructor(spare) {
    this.spare = spare;
    this.known = new Map();
  }
  async place(file) {
    const dir = path.dirname(file),
      k = this.known.get(dir);
    let ok = k?.ok;
    if (!k || (!k.ok && Date.now() - k.t > 60000)) {
      ok = await takes(dir);
      this.known.set(dir, { ok, t: Date.now() });
    }
    if (!ok) await mkdir(this.spare, { recursive: true });
    return { folder: ok ? dir : this.spare, away: !ok };
  }
  async list(file) {
    const p = await this.place(file);
    return { ...p, files: (await readdir(p.folder)).filter((n) => kinds.backup.test(n)) };
  }
  async size(file, name) {
    return (await stat(at((await this.place(file)).folder, name, 'backup')).catch(none))?.size ?? -1;
  }
  async read(file, name, from, to) {
    const f = await open(at((await this.place(file)).folder, name, 'backup'), 'r');
    try {
      const b = Buffer.alloc(Math.max(0, to - from));
      let n = 0;
      while (n < b.length) {
        const { bytesRead } = await f.read(b, n, b.length - n, from + n);
        if (!bytesRead) break;
        n += bytesRead;
      }
      return b.subarray(0, n);
    } finally {
      await f.close();
    }
  }
  /** Adds to the end, which has to be where the page thinks it is. Nothing that is there is written again. */
  async append(file, name, from, data) {
    const { folder } = await this.place(file),
      p = at(folder, name, 'backup');
    try {
      const f = await open(p, constants.O_WRONLY | constants.O_APPEND | (from ? 0 : constants.O_CREAT));
      try {
        if ((await f.stat()).size !== from) throw new Error('The backup file was changed by another program');
        await f.writeFile(data);
        await f.sync();
      } finally {
        await f.close();
      }
    } catch (e) {
      this.known.delete(folder);
      throw e;
    }
  }
}

// ---------- old versions ----------
export const versionsIn = async (dir) =>
  (
    await Promise.all(
      (await readdir(dir))
        .filter((n) => kinds.version.test(n))
        .map(async (name) => {
          const s = await stat(path.join(dir, name)).catch(() => null);
          return s?.isFile() ? { name, size: s.size, time: s.mtimeMs } : null;
        }),
    )
  ).filter((x) => x);
export const pathOf = (dir, name) => at(dir, name, 'version');
/** Adds to a history file, or begins one. `was` is the hash of the file that the page has read, '' for none. The old file stays whole until the new one is complete. */
export async function addHistory(dir, name, was, data) {
  const p = at(dir, name, 'history');
  return locked(
    p,
    async () => {
      const there = await stat(p).then(() => sumFile(p), none);
      if ((there ?? '') !== was) return { changed: true };
      const tmp = path.join(dir, `~${name}.${randomBytes(3).toString('hex')}.tmp`);
      try {
        if (there) await copyFile(p, tmp);
        const f = await open(tmp, there ? 'a' : 'wx');
        try {
          await f.writeFile(data);
          await f.sync();
        } finally {
          await f.close();
        }
        for (let i = 0; ; i++)
          try {
            await rename(tmp, p);
            break;
          } catch (e) {
            if (i > 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
            await new Promise((r) => setTimeout(r, 100 * 2 ** i));
          }
      } catch (e) {
        await unlink(tmp).catch(() => {});
        throw e;
      }
      return { path: p };
    },
    15000,
  );
}
/** Moves files to the bin with `trash`, each only when it is still the file with this hash. Nothing is ever deleted for good. */
export async function toBin(dir, list, busy, trash) {
  const done = [],
    kept = [];
  for (const { name, sum } of list)
    try {
      const p = at(dir, name, 'version');
      if (kinds.history.test(name)) throw new Error('not allowed');
      if (busy(p)) {
        kept.push({ name, why: 'it is open' });
        continue;
      }
      if ((await sumFile(p)) !== sum) {
        kept.push({ name, why: 'it was changed since' });
        continue;
      }
      await trash(p);
      done.push(name);
    } catch (e) {
      kept.push({
        name,
        why: e.code === 'ENOENT' ? 'it is not there any more' : 'this folder has no bin, or the file is in use',
      });
    }
  return { done, kept };
}
