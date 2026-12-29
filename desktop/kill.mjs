// Ends an app at once, as a power cut does. On Windows Playwright starts it through a shell, so the process it knows is not the app: the whole tree has to go.
import { spawnSync } from 'node:child_process';
export const kill = (p) => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
  else p.kill('SIGKILL');
};
