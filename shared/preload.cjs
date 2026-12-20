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
  svc: (request) => ipcRenderer.invoke('svc:request', request),
  svcSession: (host, key, path) => ipcRenderer.invoke('svc:session', { host, key, path }),
  svcHasSession: (host) => ipcRenderer.invoke('svc:has-session', host),
  svcBinary: (request) => ipcRenderer.invoke('svc:binary', request),
  invoke: (channel, payload) => ipcRenderer.invoke('app:invoke', channel, payload),
  onEvent: (cb) => ipcRenderer.on('app:event', (_event, msg) => cb(msg)),
  checker: {
    load: () => ipcRenderer.invoke('checker:load'),
    save: (data) => ipcRenderer.invoke('checker:save', data),
  },

});
