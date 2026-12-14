// Rotur Web — a thin desktop window around one of Rotur's web apps.
// Launch with: rotur-web.AppImage --app=<slug>   (see shared/rotur-apps.mjs)
import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findWebApp } from '../../shared/rotur-apps.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dirname, '..', '..');

const arg = process.argv.find((value) => value.startsWith('--app='));
const slug = arg ? arg.slice('--app='.length) : '';
const target = findWebApp(slug);

if (!target) {
  // No app named: open a tiny chooser page.
}

const label = target?.name || 'Rotur Web';
app.setPath('userData', path.join(app.getPath('appData'), `Rotur Web ${slug || 'home'}`));

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 1120, height: 780, minWidth: 720, minHeight: 520,
    backgroundColor: '#111', title: label,
    icon: path.join(root, 'build', 'web', 'icon.png'),
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.once('ready-to-show', () => window.show());
  if (target) window.loadURL(target.url);
  else window.loadFile(path.join(dirname, 'index.html'));
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (new URL(url).protocol === 'https:') shell.openExternal(url);
    } catch { /* ignore */ }
    return { action: 'deny' };
  });
  window.on('closed', () => { window = null; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label, submenu: [{ role: 'reload' }, { role: 'back' }, { role: 'forward' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
  ]));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
