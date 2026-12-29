// Work for the command line and AI agents that needs the page, such as a Word file. A folder holds what comes in and what goes out.
import { app, BrowserWindow, protocol, session } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const jobFolder = () => process.argv.find((a) => a.startsWith('--job='))?.slice(6) ?? '';
export async function runJob(dir, serve, origin) {
  const at = (n) => path.join(dir, n),
    finish = (o) => {
      writeFileSync(at('out.tmp'), JSON.stringify(o));
      renameSync(at('out.tmp'), at('out.json'));
    };
  try {
    const { kind, name } = JSON.parse(readFileSync(at('job.json'), 'utf8'));
    session.defaultSession.setSpellCheckerEnabled(false);
    protocol.handle('app', (req) =>
      new URL(req.url).pathname === '/job/in' ? new Response(readFileSync(at('in'))) : serve(req),
    );
    const w = new BrowserWindow({
      show: false,
      width: 1200,
      height: 900,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', (_e, d) => {
      finish({ error: `The page stopped: ${d.reason}` });
      app.exit(1);
    });
    await w.loadURL(`${origin}/job.html`);
    const r = await w.webContents.executeJavaScript(`window.job(${JSON.stringify(kind)}, ${JSON.stringify(name)})`);
    for (const [n, d] of Object.entries(r.files)) writeFileSync(at(`out-${n}`), d);
    finish({ ...r.info, files: Object.keys(r.files) });
  } catch (e) {
    finish({ error: String(e?.message ?? e) });
  }
  app.exit(0);
}
