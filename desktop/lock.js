import { randomUUID } from 'node:crypto';
import { readFile, realpath, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hash } from './files.js';

/** Not touched for this long: its holder is gone, even if another program has its process number now. */
const DEAD = 60000;
const rest = (ms) => new Promise((r) => setTimeout(r, ms)),
  age = (f) =>
    stat(f).then(
      (s) => Date.now() - s.mtimeMs,
      () => 0,
    );
async function abandoned(f) {
  if ((await age(f)) > DEAD) return true;
  const pid = Number((await readFile(f, 'utf8').catch(() => '')).split(' ')[0]);
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e.code === 'ESRCH';
  }
}
/** Makes the file, or says that it is there. Windows refuses for a moment while an old one is being deleted. */
async function make(f, text) {
  try {
    await writeFile(f, text, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code === 'EEXIST' || (process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(e.code)))
      return false;
    throw e;
  }
}
export async function lockOf(file) {
  let p = path.resolve(file);
  p = await realpath(p).catch(() => p);
  if (process.platform !== 'linux') p = p.toLowerCase();
  return path.join(os.tmpdir(), `texpaper-${hash(p).slice(0, 16)}.lock`);
}
/** One change at a time for each paper, from the app and from any number of commands: reading, changing and writing belong together. The lock is in the temporary folder, so nothing appears next to the paper. */
export async function locked(file, f, wait = 60000) {
  const lock = await lockOf(file),
    mine = `${process.pid} ${randomUUID()}`,
    end = Date.now() + wait;
  while (!(await make(lock, mine))) {
    // Only one at a time may clear away what a stopped program left, and it looks again first.
    if (await abandoned(lock)) {
      const g = `${lock}.old`;
      if (await make(g, mine)) {
        try {
          if (await abandoned(lock)) await unlink(lock).catch(() => {});
        } finally {
          await unlink(g).catch(() => {});
        }
      } else if ((await age(g)) > DEAD) await unlink(g).catch(() => {});
    }
    if (Date.now() > end)
      throw Object.assign(new Error('another program is still changing this paper. Try again in a moment'), {
        code: 'LOCKED',
      });
    await rest(20 + Math.random() * 60);
  }
  const alive = setInterval(() => {
    const t = new Date();
    utimes(lock, t, t).catch(() => {});
  }, 5000);
  alive.unref();
  try {
    return await f();
  } finally {
    clearInterval(alive);
    if ((await readFile(lock, 'utf8').catch(() => '')) === mine)
      for (let i = 0; i < 5; i++)
        try {
          await unlink(lock);
          break;
        } catch (e) {
          if (e.code === 'ENOENT') break;
          await rest(50);
        }
  }
}
