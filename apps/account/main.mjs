// Rotur Account — the suite's account app.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeUrl, registerAuthIpc, restoreSession } from '../../shared/rotur.mjs';
import { buildMenu } from '../../shared/menu.mjs';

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

// Each suite app keeps its own Electron profile, so they can run side by side.
app.setPath('userData', path.join(app.getPath('appData'), 'Rotur Account'));

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 1000,
    height: 720,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#111',
    title: 'Rotur Account',
    icon: path.join(root, 'build', 'account', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  window.once('ready-to-show', () => window.show());
  window.loadFile(path.join(dirname, 'index.html'));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.on('closed', () => {
    window = null;
  });
}

const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.env.ROTUR_TEST !== '1') app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app.whenReady().then(() => {
    restoreSession();
    buildMenu('Rotur Account');
    registerAuthIpc({ getWindow: () => window });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
