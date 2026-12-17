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
    let pingTimer = null;
    const send = (msg) => getWindow()?.webContents.send('app:event', { app: 'sable', msg });
    const raw = (frame) => {
      if (!socket || socket.readyState !== 1) return false;
      socket.send(JSON.stringify(frame));
      return true;
    };
    const stopPing = () => { if (pingTimer) clearInterval(pingTimer); pingTimer = null; };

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
          stopPing();
          pingTimer = setInterval(() => raw({ type: 'ping' }), 25000);
          resolve();
        };
        socket.onerror = () => reject(new Error('Could not connect to Sable'));
        socket.onmessage = (event) => {
          let msg;
          try { msg = JSON.parse(String(event.data)); } catch { return; }
          send(msg);
        };
        socket.onclose = () => { stopPing(); send({ type: 'closed' }); socket = null; };
      });
      return { ok: true };
    });

    handle('sable:open-thread', ({ thread, before }) => {
      const frame = { type: 'open', thread: thread || 'main', limit: 60 };
      if (before) frame.before = before;
      if (!raw(frame)) throw new Error('Not connected');
      return { ok: true };
    });

    handle('sable:send', ({ text, thread, nonce }) => {
      if (!raw({ type: 'send', thread: thread || 'main', text, nonce: nonce || `${Date.now()}-${Math.random()}` })) {
        throw new Error('Not connected');
      }
      return { ok: true };
    });

    handle('sable:stop', ({ thread }) => {
      raw({ type: 'stop', thread: thread || 'main' });
      return { ok: true };
    });

    handle('sable:new-thread', ({ request }) => {
      if (!raw({ type: 'thread.create', request, scope: 'personal' })) throw new Error('Not connected');
      return { ok: true };
    });

    handle('sable:close', () => { stopPing(); try { socket?.close(); } catch { /* ignore */ } return { ok: true }; });
  },
});
