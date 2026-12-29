import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fail } from './fail';

/** The app itself: this very program when it runs the command, else the copy in desktop/. */
function app(): string[] {
  if (import.meta.dirname.includes('app.asar')) return [process.execPath];
  const desktop = [path.join(import.meta.dirname, '../desktop'), path.join(import.meta.dirname, '../../desktop')].find(
    (d) => existsSync(path.join(d, 'main.js')),
  );
  if (desktop && process.versions.electron) return [process.execPath, desktop];
  if (desktop)
    try {
      return [createRequire(path.join(desktop, 'main.js'))('electron') as string, desktop];
    } catch {
      /* not installed */
    }
  return fail(
    'This needs the TexPaper app. Use the command that comes with the installed app, or run "npm ci" in the folder desktop.',
  );
}
/** Word files and drawings are made by the page of the app, out of sight, so they are the same as from its buttons. */
async function job(
  kind: string,
  data: Uint8Array,
  name: string,
): Promise<{ info: Record<string, unknown>; file(n: string): Promise<Uint8Array> }> {
  const [exe, ...args] = app(),
    dir = await mkdtemp(path.join(os.tmpdir(), 'texpaper-job-'));
  try {
    await writeFile(path.join(dir, 'in'), data);
    await writeFile(path.join(dir, 'job.json'), JSON.stringify({ kind, name }));
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const screen =
      process.platform !== 'linux' || env.DISPLAY || env.WAYLAND_DISPLAY
        ? []
        : ['--ozone-platform=headless', '--disable-gpu'];
    const root = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : [];
    let said = '';
    await new Promise<void>((ok, no) => {
      const p = spawn(exe, [...args, ...screen, ...root, `--job=${dir}`], {
        env,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      p.stderr.on('data', (d) => {
        said = (said + d).slice(-2000);
      });
      const t = setTimeout(() => {
        p.kill();
        no(new Error('The app did not answer within 3 minutes.'));
      }, 180000);
      p.on('error', (e) => {
        clearTimeout(t);
        no(e);
      });
      p.on('exit', () => {
        clearTimeout(t);
        ok();
      });
    });
    const out = await readFile(path.join(dir, 'out.json'), 'utf8').catch(() =>
      fail(`The app stopped before it was done. ${said.trim().split('\n').at(-1) ?? ''}`),
    );
    const info = JSON.parse(out);
    if (info.error) fail(info.error);
    const files = new Map<string, Uint8Array>();
    for (const n of info.files as string[]) files.set(n, new Uint8Array(await readFile(path.join(dir, `out-${n}`))));
    return { info, file: async (n) => files.get(n)! };
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
export async function wordFile(paper: Uint8Array): Promise<{ data: Uint8Array; warnings: string[] }> {
  const r = await job('docx', paper, 'paper.texpaper');
  return { data: await r.file('docx'), warnings: r.info.warnings as string[] };
}
/** Any project, with its pictures made ready, as a .texpaper file. */
export async function projectFile(data: Uint8Array, name: string): Promise<{ data: Uint8Array; missing: string[] }> {
  const r = await job('open', data, name);
  return { data: await r.file('paper'), missing: r.info.missing as string[] };
}
export async function convertInApp(data: Uint8Array, name: string) {
  const r = await job('picture', data, name),
    i = r.info as { ext: string; mime: string; w: number; h: number; orig?: { name: string; mime: string } };
  return {
    ext: i.ext,
    mime: i.mime,
    w: i.w,
    h: i.h,
    data: await r.file('picture'),
    orig: i.orig && { ...i.orig, data: await r.file('orig') },
  };
}
