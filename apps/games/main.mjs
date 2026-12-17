// Rotur Games — native live match client.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentToken, runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

runNativeApp({
  name: 'Rotur Games',
  dir: dirname,
  iconSlug: 'games',
  hosts: ['games.rotur.dev', 'api.rotur.dev'],
  setup({ getWindow, handle }) {
    let socket = null;
    const send = (msg) => getWindow()?.webContents.send('app:event', { app: 'games', msg });
    handle('games:connect', async () => {
      try { socket?.close(); } catch { /* ignore */ }
      await new Promise((resolve, reject) => {
        socket = new WebSocket('wss://games.rotur.dev/api/live');
        socket.onopen = () => {
          socket.send(JSON.stringify({ type: 'auth', token: currentToken() }));
          resolve();
        };
        socket.onerror = () => reject(new Error('Could not connect to Games'));
        socket.onmessage = (event) => {
          let msg; try { msg = JSON.parse(String(event.data)); } catch { return; }
          send(msg);
        };
        socket.onclose = () => { send({ type: 'closed' }); socket = null; };
      });
      return { ok: true };
    });
    handle('games:close', () => { try { socket?.close(); } catch { /* ignore */ } return { ok: true }; });
  },
});
