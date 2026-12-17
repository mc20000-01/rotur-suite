// Rotur Sable — native AI chat over Sable's WebSocket.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentToken, runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

runNativeApp({
  name: 'Rotur Sable',
  dir: dirname,
  iconSlug: 'sable',
  hosts: ['sable.rotur.dev', 'api.rotur.dev'],
  setup({ getWindow, handle }) {
    let socket = null;
    const send = (msg) => getWindow()?.webContents.send('app:event', { app: 'sable', msg });

    handle('sable:connect', async () => {
      if (socket && socket.readyState === 1) return { ok: true };
      try { socket?.close(); } catch { /* ignore */ }
      await new Promise((resolve, reject) => {
        socket = new WebSocket('wss://sable.rotur.dev/api/ws');
        socket.onopen = () => {
          socket.send(JSON.stringify({
            type: 'auth',
            token: currentToken(),
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }));
          resolve();
        };
        socket.onerror = () => reject(new Error('Could not connect to Sable'));
        socket.onmessage = (event) => {
          let msg;
          try { msg = JSON.parse(String(event.data)); } catch { return; }
          send(msg);
        };
        socket.onclose = () => { send({ type: 'closed' }); socket = null; };
      });
      return { ok: true };
    });

    handle('sable:send', ({ text, thread, nonce }) => {
      if (!socket || socket.readyState !== 1) throw new Error('Not connected');
      socket.send(JSON.stringify({ type: 'send', thread: thread || null, text, nonce: nonce || `${Date.now()}-${Math.random()}` }));
      return { ok: true };
    });

    handle('sable:close', () => { try { socket?.close(); } catch { /* ignore */ } return { ok: true }; });
  },
});
