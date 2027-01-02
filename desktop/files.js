// Files on disk and the name of the person using the computer. No Electron in here, so plain Node can test it.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { open, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const seenNow = new Map();
export const hash = (b) => createHash('sha256').update(b).digest('hex');
export const paperIn = (p) => typeof p === 'string' && /\.texpaper$/i.test(p);
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** The new file is complete on disk before it takes the old one's place, so a crash never leaves half a paper. */
export async function writeWhole(p, data) {
  // What a crash in the middle of an earlier save left behind.
  const dir = path.dirname(p),
    own = `~${path.basename(p)}.`;
  for (const n of await readdir(dir).catch(() => []))
    if (
      n.startsWith(own) &&
      /^[0-9a-f]{6}\.tmp$/.test(n.slice(own.length)) &&
      Date.now() - ((await stat(path.join(dir, n)).catch(() => null))?.mtimeMs ?? Infinity) > 60000
    )
      await unlink(path.join(dir, n)).catch(() => {});
  const tmp = path.join(path.dirname(p), `~${path.basename(p)}.${randomBytes(3).toString('hex')}.tmp`);
  try {
    const f = await open(tmp, 'w');
    try {
      await f.writeFile(data);
      await f.sync();
    } finally {
      await f.close();
    }
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
  // A sync program or virus scanner may hold the old file for a moment.
  for (let i = 0; ; i++)
    try {
      return await rename(tmp, p);
    } catch (e) {
      if (i < 5 && ['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        await new Promise((r) => setTimeout(r, 100 * 2 ** i));
        continue;
      }
      try {
        await writeFile(p, data);
      } finally {
        await unlink(tmp).catch(() => {});
      }
      return;
    }
}

/** Which file each paper in the app belongs to: path, `sum` of the paper as saved, `disk` hash of the file as it was. */
export class Files {
  constructor(file) {
    this.file = file;
    this.map = new Map();
    this.work = Promise.resolve();
    try {
      this.map = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))));
    } catch {
      /* none yet */
    }
  }
  get(id) {
    return this.map.get(id);
  }
  idOf(p) {
    for (const [id, f] of this.map) if (same(f.path, p)) return id;
    return '';
  }
  set(id, f) {
    for (const [k, x] of this.map) if (k !== id && same(x.path, f.path)) this.map.delete(k);
    this.map.set(id, f);
    return this.write();
  }
  write() {
    const t = JSON.stringify(Object.fromEntries(this.map));
    this.work = this.work.then(() => writeWhole(this.file, t)).catch(() => {});
    return this.work;
  }
  /** The paper keeps its words, but has no file any more. */
  forget(id) {
    this.map.delete(id);
    return this.write();
  }
  note(p, h) {
    seenNow.set(p, h);
  }
  seen(p) {
    return seenNow.get(p);
  }
}

// Plain text and no double quotes: hidden or encoded scripts make virus scanners suspicious.
const SCRIPT = [
  "$o = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Office\\Common\\UserInfo' -ErrorAction SilentlyContinue).UserName",
  "$a = $null; try { $a = ([adsi]('WinNT://' + $env:USERDOMAIN + '/' + $env:USERNAME + ',user')).FullName } catch { }",
  '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$o + [char]10 + [string]$a))',
].join('; ');
export const pickName = (list) =>
  list
    .map((x) =>
      String(x ?? '')
        .replace(/[\0-\x1f]/g, '')
        .trim(),
    )
    .find((x) => x && x.length < 80) ?? '';
/** The name Word uses, else the name of the computer's account, else the short login name. It is read here and sent nowhere. */
export function authorName() {
  const login = (() => {
    try {
      return os.userInfo().username;
    } catch {
      return '';
    }
  })();
  if (process.platform === 'darwin')
    return new Promise((ok) =>
      execFile('/usr/bin/id', ['-F'], { timeout: 3000 }, (_e, out) => ok(pickName([out, login]))),
    );
  if (process.platform !== 'win32') return Promise.resolve(login);
  return new Promise((ok) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', SCRIPT],
      { timeout: 6000, windowsHide: true },
      (_e, out) => ok(pickName([...Buffer.from(String(out).trim(), 'base64').toString('utf8').split('\n'), login])),
    ),
  );
}
