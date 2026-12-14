// Shared Electron shell for Rotur apps that ship a built web frontend (webdist/).
import { app, BrowserWindow, Menu, shell } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

function pickPlatform() {
  if (!process.argv.some((a) => a.startsWith('--ozone-platform'))) {
    if (process.env.WAYLAND_DISPLAY) app.commandLine.appendSwitch('ozone-platform', 'wayland');
    else app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  }
}

function isSafe(url) {
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = decodeURIComponent(u.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        const file = path.resolve(path.join(root, '.' + rel));
        if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
        let final = file;
        if (!fs.existsSync(final) || fs.statSync(final).isDirectory()) {
          const idx = path.join(final, 'index.html');
          if (fs.existsSync(idx)) final = idx;
          else { res.writeHead(404); res.end('Not found'); return; }
        }
        const data = fs.readFileSync(final);
        res.writeHead(200, { 'Content-Type': MIME[path.extname(final).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      } catch (e) {
        res.writeHead(500); res.end(String(e?.message || e));
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
    server.on('error', reject);
  });
}

export function runLocalApp({ name, dir, slug, targetUrl, width=1120, height=780, minWidth=720, minHeight=520 }) {
  pickPlatform();
  const root = path.join(dir, '..', '..');
  app.setPath('userData', path.join(app.getPath('appData'), name.replace(/[^A-Za-z0-9]+/g, ' ').trim()));
  let window = null;
  let staticServer = null;

  async function createWindow() {
    window = new BrowserWindow({
      width, height, minWidth, minHeight,
      backgroundColor: '#111', title: name,
      icon: path.join(root, 'build', slug, 'icon.png'),
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    window.once('ready-to-show', () => window.show());
    window.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('[load-failed]', code, desc, url);
    });
    window.webContents.on('render-process-gone', (_e, details) => {
      console.error('[renderer-gone]', details);
    });

    const webdist = path.join(dir, 'webdist');
    const localIndex = path.join(webdist, 'app', 'index.html');
    const rootIndex = path.join(webdist, 'index.html');
    if (fs.existsSync(localIndex) || fs.existsSync(rootIndex)) {
      const { server, origin } = await startStaticServer(webdist);
      staticServer = server;
      const entry = fs.existsSync(localIndex) ? `${origin}/app/index.html` : `${origin}/index.html`;
      await window.loadURL(entry);
    } else {
      await window.loadURL(targetUrl);
    }

    window.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafe(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    window.on('closed', () => {
      window = null;
      if (staticServer) { try { staticServer.close(); } catch {} staticServer = null; }
    });
  }

  function buildMenu() {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: name, submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'back' }, { role: 'forward' }, { type: 'separator' }, { role: 'quit' }] },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
    ]));
  }

  const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }
  if (process.env.ROTUR_TEST !== '1') app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(() => { buildMenu(); createWindow().catch((e) => console.error('[createWindow]', e)); });
  app.on('window-all-closed', () => app.quit());
}
