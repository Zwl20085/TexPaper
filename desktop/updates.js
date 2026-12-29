// Looks for a newer release on GitHub, downloads what changed, and puts it in place when the app closes.
import { app } from 'electron';
import updater from 'electron-updater';

const HOURS = 3;
export function startUpdates(changed) {
  const state = { ready: false, coming: false, version: '', install: () => {} };
  if (!app.isPackaged)
    globalThis.updateForTest = (install) => {
      Object.assign(state, { ready: !!install, coming: !install, version: '9.9.9', install });
      changed(state);
    };
  // Mac copies are built by their owner and are not signed, so they cannot replace themselves.
  if (!app.isPackaged || process.platform !== 'win32' || process.env.EDITOR_NO_UPDATE) return state;
  const { autoUpdater } = updater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  // Silent, and the app comes back by itself.
  state.install = () => autoUpdater.quitAndInstall(true, true);
  autoUpdater.on('update-available', (i) => {
    if (state.ready && state.version === i.version) return;
    Object.assign(state, { ready: false, coming: true, version: i.version });
    changed(state);
  });
  autoUpdater.on('update-downloaded', (i) => {
    state.ready = true;
    state.coming = false;
    state.version = i.version;
    changed(state);
  });
  // Offline, or GitHub not reachable: the next round tries again.
  autoUpdater.on('error', (e) => {
    console.warn('update', e?.message);
    if (state.coming) {
      state.coming = false;
      changed(state);
    }
  });
  const look = () => void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(look, 8000);
  setInterval(look, HOURS * 36e5);
  return state;
}
