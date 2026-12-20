/* Shared Android bridge: exposes the same window.roturSuite API as the desktop
   preload, backed by the native Android bridge. Loaded by every app; inert on desktop. */
(function () {
  if (!window.AndroidBridge || window.roturSuite) return;

  function toError(message) {
    return new Error(message || 'Native bridge error');
  }

  function rawInvoke(method, args) {
    let text;
    try {
      text = window.AndroidBridge.invoke(method, JSON.stringify(args || []));
    } catch (error) {
      throw toError(String(error && error.message ? error.message : error));
    }
    let result;
    try {
      result = text ? JSON.parse(text) : null;
    } catch {
      result = text;
    }
    if (result && typeof result === 'object' && result.__error) throw toError(result.message);
    return result;
  }

  function invoke(method, args) {
    return new Promise((resolve, reject) => {
      try {
        resolve(rawInvoke(method, args));
      } catch (error) {
        reject(error);
      }
    });
  }

  function base64ToBytes(b64) {
    const binary = atob(b64 || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64(value) {
    const bytes = value instanceof Uint8Array
      ? value
      : value instanceof ArrayBuffer
        ? new Uint8Array(value)
        : new Uint8Array(value.buffer ? value.buffer : value);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  const eventHandlers = [];
  window.__roturEvent = function (payload) {
    let data = payload;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch { return; }
    }
    for (const handler of eventHandlers) {
      try { handler(data); } catch { /* keep other listeners alive */ }
    }
  };

  const suite = {
    signedIn: () => invoke('auth:signed-in', []),
    signIn: () => invoke('auth:start', []),
    poll: () => invoke('auth:poll', []),
    cancel: () => invoke('auth:cancel', []),
    signOut: () => invoke('auth:sign-out', []),
    call: (method, path, body) => invoke('api:call', [method, path, body]),
    openExternal: (url) => invoke('shell:open', [url]),
    appInfo: () => invoke('app:info', []),
    identity: () => invoke('session:identity', []),
    token: () => invoke('auth:token', []),
    permissions: () => invoke('permissions:check', []),
    service: (request) => invoke('service:call', [request]),
    svc: (request) => invoke('svc:request', [request]),
    svcSession: (host, key, path) => invoke('svc:session', [{ host, key, path }]),
    svcHasSession: (host) => invoke('svc:has-session', [host]),
    svcBinary: (request) => invoke('svc:binary', [request]),
    invoke: (channel, payload) => invoke('app:invoke', [channel, payload]),
    onEvent: (cb) => {
      if (typeof cb === 'function') eventHandlers.push(cb);
      return () => {
        const index = eventHandlers.indexOf(cb);
        if (index >= 0) eventHandlers.splice(index, 1);
      };
    },

    drive: {
      list: (folder) => invoke('app:invoke', ['drive:list', { folder }]),
      upload: (folder) => invoke('app:invoke', ['drive:upload', { folder }]),
      open: (entry) => invoke('app:invoke', ['drive:open', entry]),
      remove: (uuid) => invoke('app:invoke', ['drive:remove', { uuid }]),
      mkdir: (folder, name) => invoke('app:invoke', ['drive:mkdir', { folder, name }]),
      usage: () => invoke('app:invoke', ['drive:usage', {}]),
      mount: () => invoke('app:invoke', ['drive:mount', {}]),
      mountStatus: () => invoke('app:invoke', ['drive:mountStatus', {}]),
      autoMount: () => invoke('app:invoke', ['drive:autoMount', {}]),
      unmount: () => invoke('app:invoke', ['drive:unmount', {}]),
      getSettings: () => invoke('app:invoke', ['drive:getSettings', {}]),
      setSettings: (settings) => invoke('app:invoke', ['drive:setSettings', settings || {}]),
      backupNow: () => invoke('app:invoke', ['drive:backupNow', {}]),
      listBackups: () => invoke('app:invoke', ['drive:listBackups', {}]),
      restoreBackup: (id) => invoke('app:invoke', ['drive:restoreBackup', { id }]),
      deleteBackup: (id) => invoke('app:invoke', ['drive:deleteBackup', { id }]),
      unlock: (password) => invoke('app:invoke', ['drive:unlock', { password }]),
      lock: (password) => invoke('app:invoke', ['drive:lock', { password }]),
      unlocked: () => invoke('app:invoke', ['drive:unlocked', {}]),
      saveText: (name, content, folder) => invoke('app:invoke', ['drive:saveText', { name, content, folder }]),
      readBytes: async (id, folder) => {
        const result = await invoke('app:invoke', ['drive:readBytes', { id, folder }]);
        if (!result || result.data == null) return null;
        return base64ToBytes(result.data);
      },
      encrypt: (id, folder) => invoke('app:invoke', ['drive:encrypt', { id, folder }]),
      decrypt: (id, folder) => invoke('app:invoke', ['drive:decrypt', { id, folder }]),
      lockFolder: (folder) => invoke('app:invoke', ['drive:lockFolder', { folder }]),
      unlockFolder: (folder) => invoke('app:invoke', ['drive:unlockFolder', { folder }]),
    },

    notes: {
      list: (password) => invoke('app:invoke', ['notes:list', { password }]),
      open: (id, password) => invoke('app:invoke', ['notes:open', { id, password }]),
      save: (note) => invoke('app:invoke', ['notes:save', note || {}]),
      remove: (id) => invoke('app:invoke', ['notes:remove', { id }]),
      vault: () => invoke('app:invoke', ['notes:vault', {}]),
      unlock: (password) => invoke('app:invoke', ['notes:unlock', { password }]),
      lock: (password) => invoke('app:invoke', ['notes:lock', { password }]),
    },

    mail: {
      request: (method, path, params) => invoke('app:invoke', ['mail:request', { method, path, params }]),
    },

    gate: {
      request: (method, path, params) => invoke('app:invoke', ['gate:request', { method, path, params }]),
    },

    beam: {
      save: (name, bytes) => invoke('app:invoke', ['beam:save', { name, data: bytesToBase64(bytes) }]),
    },
  };

  window.roturSuite = suite;
})();
