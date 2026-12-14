// Rotur Beam — send files between your own Rotur devices with WebRTC.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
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

app.setPath('userData', path.join(app.getPath('appData'), 'Rotur Beam'));

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 880, height: 680, minWidth: 640, minHeight: 480,
    backgroundColor: '#111', title: 'Rotur Beam',
    icon: path.join(root, 'build', 'beam', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    },
  });
  window.once('ready-to-show', () => window.show());
  window.loadFile(path.join(dirname, 'index.html'));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.on('closed', () => { window = null; });
}

ipcMain.handle('beam:save', async (_event, name, bytes) => {
  const safeName = String(name || 'beam-file').replace(/[/\\]/g, '_');
  const result = await dialog.showSaveDialog(window, {
    title: 'Save received file',
    defaultPath: path.join(os.homedir(), 'Downloads', safeName),
  });
  if (result.canceled || !result.filePath) return { saved: false };
  fs.writeFileSync(result.filePath, Buffer.from(bytes));
  return { saved: true, path: result.filePath };
});

const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.env.ROTUR_TEST !== '1') app.on('second-instance', () => {
    if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
  });
  app.whenReady().then(() => {
    restoreSession();
    buildMenu('Rotur Beam');
    registerAuthIpc({ getWindow: () => window });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
