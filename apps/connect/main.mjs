// Rotur Connect — native remote device and tunnel client.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { currentToken, runNativeApp } from '../../shared/rotur-lib.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

runNativeApp({
  name: 'Rotur Connect',
  dir: dirname,
  iconSlug: 'connect',
  hosts: ['connect.rotur.dev', 'api.rotur.dev'],
  authKey: 'rotur-connect',
  setup({ getWindow, handle }) {
    let socket = null;
    const send = (msg) => getWindow()?.webContents.send('app:event', { app: 'connect', msg });
    handle('connect:ws', async () => {
      try { socket?.close(); } catch { /* ignore */ }
      await new Promise((resolve, reject) => {
        socket = new WebSocket('wss://connect.rotur.dev/ws');
        socket.onopen = () => resolve();
        socket.onerror = () => reject(new Error('Could not connect to Connect'));
        socket.onmessage = (event) => {
          let msg; try { msg = JSON.parse(String(event.data)); } catch { return; }
          if (msg.type === 'hello') {
            socket.send(JSON.stringify({
              type: 'auth', client: 'agent', token: currentToken(),
              device: { name: 'Rotur Connect Desktop', os: process.platform },
            }));
            return;
          }
          send(msg);
        };
        socket.onclose = () => { send({ type: 'closed' }); socket = null; };
      });
      return { ok: true };
    });
  },
});
