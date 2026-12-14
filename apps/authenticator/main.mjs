// Rotur Authenticator — a local desktop build of Rotur's Authenticator.
import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = "Rotur Authenticator";
const TARGET = "https://authenticator.rotur.dev";

const dirname = path.dirname(fileURLToPath(import.meta.url));

// Auto-select Wayland/X11 so the GUI opens on both.
if (!process.argv.some((a) => a.startsWith('--ozone-platform'))) {
  if (process.env.WAYLAND_DISPLAY) {
    app.commandLine.appendSwitch('ozone-platform', 'wayland');
  } else {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  }
}

const root = path.join(dirname, '..', '..');

app.setPath('userData', path.join(app.getPath('appData'), NAME.replace(/[^A-Za-z0-9]+/g, ' ').trim()));

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 1120, height: 780, minWidth: 720, minHeight: 520,
    backgroundColor: '#111', title: NAME,
    icon: path.join(root, 'build', 'authenticator', 'icon.png'),
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.once('ready-to-show', () => window.show());
  window.loadURL(TARGET);
  window.webContents.setWindowOpenHandler(({ url }) => {
    try { if (new URL(url).protocol === 'https:') shell.openExternal(url); } catch {}
    return { action: 'deny' };
  });
  window.on('closed', () => { window = null; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: NAME, submenu: [{ role: 'reload' }, { role: 'back' }, { role: 'forward' }, { type: 'separator' }, { role: 'quit' }] },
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
