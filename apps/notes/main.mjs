// Rotur Notes — reads and writes the real notes in application data/notes@rotur.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeUrl, registerAuthIpc, restoreSession } from '../../shared/rotur.mjs';
import { buildMenu } from '../../shared/menu.mjs';
import {
  deleteNote,
  listNotes,
  lockVault,
  openNote,
  saveNote,
  unlock,
  vaultStatus,
} from './notes-store.mjs';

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
app.setPath('userData', path.join(app.getPath('appData'), 'Rotur Notes'));

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 1060,
    height: 740,
    minWidth: 760,
    minHeight: 540,
    backgroundColor: '#111',
    title: 'Rotur Notes',
    icon: path.join(root, 'build', 'notes', 'icon.png'),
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

ipcMain.handle('notes:list', (_event, password) => listNotes({ password: password || undefined }));
ipcMain.handle('notes:open', (_event, id, password) => openNote(id, password || undefined));
ipcMain.handle('notes:save', (_event, note) => saveNote(note || {}));
ipcMain.handle('notes:delete', (_event, id) => deleteNote(id));
ipcMain.handle('notes:vault', () => vaultStatus());
ipcMain.handle('notes:unlock', (_event, password) => unlock(password));
ipcMain.handle('notes:lock', (_event, password) => lockVault(password));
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
    buildMenu('Rotur Notes');
    registerAuthIpc({ getWindow: () => window });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
