const { contextBridge, ipcRenderer: ipc, webUtils } = require('electron');
const me = ipc.sendSync('user');
contextBridge.exposeInMainWorld('desktop', {
  user: me.user,
  version: me.version,
  first: () => ipc.invoke('first'),
  open: () => ipc.invoke('open'),
  dropped: (f) => {
    const p = webUtils.getPathForFile(f);
    return p ? ipc.invoke('dropped', p) : Promise.resolve(null);
  },
  adopt: (id, path, sum) => ipc.invoke('adopt', id, path, sum),
  current: (id) => ipc.invoke('current', id),
  leave: () => ipc.invoke('leave'),
  filed: (id) => ipc.invoke('filed', id),
  save: (id, data, sum, name, as) => ipc.invoke('save', id, data, sum, name, as),
  onAsk: (f) =>
    ipc.on('ask', (_e, n, what) =>
      Promise.resolve(f(what))
        .catch(() => null)
        .then((v) => ipc.send('answer', n, v)),
    ),
  onTitle: (f) => ipc.on('title', (_e, t) => f(t)),
  onChanged: (f) => ipc.on('changed', () => void f()),
  reread: (id) => ipc.invoke('reread', id),
  agent: () => ipc.invoke('agent'),
  backup: {
    list: (id) => ipc.invoke('backupList', id),
    size: (id, name) => ipc.invoke('backupSize', id, name),
    read: (id, name, from, to) => ipc.invoke('backupRead', id, name, from, to),
    append: (id, name, from, data) => ipc.invoke('backupAppend', id, name, from, data),
  },
  versions: {
    list: (id) => ipc.invoke('versionsList', id),
    read: (id, name) => ipc.invoke('versionsRead', id, name),
    add: (id, name, was, data) => ipc.invoke('versionsAdd', id, name, was, data),
    bin: (id, files) => ipc.invoke('versionsBin', id, files),
  },
  export: (data, name) => ipc.invoke('export', data, name),
  update: () =>
    ipc.invoke('update').then((u) => ({ ready: !!u?.ready, coming: !!u?.coming, version: u?.version ?? '' })),
  onUpdate: (f) => ipc.on('update', (_e, u) => f(u)),
  restart: () => ipc.invoke('restart'),
  front: () => ipc.invoke('front'),
  tell: (kind, name) => ipc.invoke('tell', kind, name),
});
