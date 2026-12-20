const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('roturSuite', {
  signedIn: () => ipcRenderer.invoke('auth:signed-in'),
  signIn: () => ipcRenderer.invoke('auth:start'),
  poll: () => ipcRenderer.invoke('auth:poll'),
  cancel: () => ipcRenderer.invoke('auth:cancel'),
  signOut: () => ipcRenderer.invoke('auth:sign-out'),
  call: (method, path, body) => ipcRenderer.invoke('api:call', method, path, body),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  appInfo: () => ipcRenderer.invoke('app:info'),
  identity: () => ipcRenderer.invoke('session:identity'),
  token: () => ipcRenderer.invoke('auth:token'),
  permissions: () => ipcRenderer.invoke('permissions:check'),
  service: (request) => ipcRenderer.invoke('service:call', request),

  notes: {
    list: (password) => ipcRenderer.invoke('notes:list', password),
    open: (id, password) => ipcRenderer.invoke('notes:open', id, password),
    save: (note) => ipcRenderer.invoke('notes:save', note),
    remove: (id) => ipcRenderer.invoke('notes:delete', id),
    vault: () => ipcRenderer.invoke('notes:vault'),
    unlock: (password) => ipcRenderer.invoke('notes:unlock', password),
    lock: (password) => ipcRenderer.invoke('notes:lock', password),
  },
  checker: {
    load: () => ipcRenderer.invoke('checker:load'),
    save: (data) => ipcRenderer.invoke('checker:save', data),
  },

});
