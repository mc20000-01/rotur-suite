// Rotur Reel — native watch-party rooms over Rotur presence.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentToken, runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

runNativeApp({
  name: 'Rotur Reel',
  dir: dirname,
  iconSlug: 'reel',
  hosts: ['reel.rotur.dev', 'api.rotur.dev'],
  setup({ getWindow, handle }) {
    let socket = null;
    const send = (msg) => getWindow()?.webContents.send('app:event', { app: 'reel', msg });
    const raw = (obj) => { try { socket?.send(JSON.stringify(obj)); return true; } catch { return false; } };
    handle('reel:connect', async () => {
      try { socket?.close(); } catch { /* ignore */ }
      await new Promise((resolve, reject) => {
        socket = new WebSocket('wss://api.rotur.dev/status/ws');
        socket.onopen = () => { raw({ type: 'auth', key: currentToken() }); resolve(); };
        socket.onerror = () => reject(new Error('Could not connect to Rotur presence'));
        socket.onmessage = (event) => {
          let msg; try { msg = JSON.parse(String(event.data)); } catch { return; }
          send(msg);
        };
        socket.onclose = () => { send({ type: 'closed' }); socket = null; };
      });
      return { ok: true };
    });
    handle('reel:join', ({ room }) => { if (!raw({ type: 'join', room })) throw new Error('Not connected'); return { ok: true }; });
    handle('reel:activity', ({ video, room }) => {
      if (!raw({ type: 'add_activity', activity: { name: 'reel', url: 'https://reel.rotur.dev', details: video || 'Watching a video' } })) throw new Error('Not connected');
      if (room) raw({ type: 'join', room });
      return { ok: true };
    });
  },
});
