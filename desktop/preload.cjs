const { contextBridge, ipcRenderer: ipc, webUtils } = require('electron');
const me = ipc.sendSync('user');
contextBridge.exposeInMainWorld('desktop', {
  user: me.user, version: me.version,
  first: () => ipc.invoke('first'), open: () => ipc.invoke('open'), dropped: (f) => { const p = webUtils.getPathForFile(f); return p ? ipc.invoke('dropped', p) : Promise.resolve(null); },
  adopt: (id, path, sum) => ipc.invoke('adopt', id, path, sum), current: (id) => ipc.invoke('current', id), leave: () => ipc.invoke('leave'), filed: (id) => ipc.invoke('filed', id), save: (id, data, sum, name, as) => ipc.invoke('save', id, data, sum, name, as),
  onAsk: (f) => ipc.on('ask', (_e, n, what) => Promise.resolve(f(what)).catch(() => null).then((v) => ipc.send('answer', n, v))),
  onChanged: (f) => ipc.on('changed', () => void f()), reread: (id) => ipc.invoke('reread', id), agent: () => ipc.invoke('agent'),
  export: (data, name) => ipc.invoke('export', data, name),
  update: () => ipc.invoke('update').then((u) => ({ ready: !!u?.ready, coming: !!u?.coming, version: u?.version ?? '' })), onUpdate: (f) => ipc.on('update', (_e, u) => f(u)), restart: () => ipc.invoke('restart'), front: () => ipc.invoke('front'), tell: (kind, name) => ipc.invoke('tell', kind, name),
});
