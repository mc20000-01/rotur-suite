// Rotur Drive — a Rotur app: its files live in the account's originOS file system.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { runBackup, listBackups, restoreBackup, deleteBackup, loadSettings, saveSettings } from './drive-backup.mjs';
import { allEntries } from '../../shared/ofsf.mjs';
import { fileURLToPath } from 'node:url';
import { isSafeUrl, registerAuthIpc, restoreSession } from '../../shared/rotur.mjs';
import { buildMenu } from '../../shared/menu.mjs';
import {
  decryptDriveFile,
  lockFolder,
  unlockFolder,
  driveUnlocked,
  driveLock,
  driveUnlock,
  encryptDriveFile,
  listing,
  makeFolder,
  openEntry,
  readDriveFileBytes,
  saveTextFile,
  removeEntryByUuid,
  upload,
  usage,
} from './drive-files.mjs';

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
app.setPath('userData', path.join(app.getPath('appData'), 'Rotur Drive'));

let window = null;
const NOGUI = process.argv.includes('--nogui');

function createWindow() {
  window = new BrowserWindow({
    width: 980,
    height: 700,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#111',
    title: 'Rotur Drive',
    icon: path.join(root, 'build', 'drive', 'icon.png'),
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
  window.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('closed', () => {
    window = null;
  });
}

ipcMain.handle('drive:list', (_event, folder) => listing(folder));
ipcMain.handle('drive:upload', (_event, folder) => upload(window, folder));
ipcMain.handle('drive:open', (_event, entry) => openEntry(entry));
ipcMain.handle('drive:remove', (_event, uuid) => removeEntryByUuid(uuid));
ipcMain.handle('drive:mkdir', (_event, folder, name) => makeFolder(folder, name));
ipcMain.handle('drive:usage', () => usage());
ipcMain.handle('drive:mountStatus', () => {
  const mount = path.join(process.env.HOME || '', 'RoturDrive');
  try {
    execSync('mountpoint -q ' + JSON.stringify(mount), { stdio: 'ignore' });
    return { mounted: true, mount };
  } catch {
    return { mounted: false, mount };
  }
});
ipcMain.handle('drive:autoMount', () => {
  const mount = path.join(process.env.HOME || '', 'RoturDrive');
  try { execSync('mountpoint -q ' + JSON.stringify(mount), { stdio: 'ignore' }); return { mounted: true, mount }; } catch {}
  // clean any stale endpoint before mounting
  try { execSync('fusermount -u -z ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  try { execSync('rm -rf ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  try { execSync('mkdir -p ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  const script = path.join(dirname, 'mount-rotur.mjs');
  try {
    const child = spawn('node', [script, mount], { detached: true, stdio: 'ignore' });
    child.unref();
    return { mounted: true, mount, started: true };
  } catch (e) {
    return { mounted: false, error: String(e?.message || e) };
  }
});
ipcMain.handle('drive:unmount', () => {
  const mount = path.join(process.env.HOME || '', 'RoturDrive');
  const backup = path.join(process.env.HOME || '', '.config', 'rotur-suite', 'drive-backup-' + Date.now());
  try {
    // backup current mounted state first
    try { execSync('cp -r ' + JSON.stringify(mount) + ' ' + JSON.stringify(backup), { stdio: 'ignore' }); } catch {}
    execSync('fusermount -u ' + JSON.stringify(mount), { stdio: 'ignore' });
    return { unmounted: true, backup };
  } catch (e) {
    return { unmounted: false, error: String(e?.message || e) };
  }
});
ipcMain.handle('drive:getSettings', () => loadSettings());
ipcMain.handle('drive:setSettings', (_event, s) => { saveSettings(s || {}); return loadSettings(); });
ipcMain.handle('drive:backupNow', async () => { try { return await runBackup(); } catch (e) { return { error: String(e?.message || e) }; } });
ipcMain.handle('drive:listBackups', () => listBackups());
ipcMain.handle('drive:restoreBackup', async (_event, id) => { try { return await restoreBackup(id); } catch (e) { return { error: String(e?.message || e) }; } });
ipcMain.handle('drive:deleteBackup', (_event, id) => deleteBackup(id));

ipcMain.handle('drive:mount', async () => {
  const script = path.join(dirname, 'mount-rotur.mjs');
  const mount = path.join(process.env.HOME || '', 'RoturDrive');
  // clean stale mountpoint
  try { execSync('fusermount -u -z ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  try { execSync('rm -rf ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  try { execSync('mkdir -p ' + JSON.stringify(mount), { stdio: 'ignore' }); } catch {}
  try {
    const child = spawn('node', [script, mount], { detached: true, stdio: 'ignore' });
    child.unref();
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
  // verify it actually mounted
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { execSync('mountpoint -q ' + JSON.stringify(mount), { stdio: 'ignore' }); return { ok: true, mount }; } catch {}
  }
  return { ok: false, error: 'Mount did not become ready' };
});
ipcMain.handle('drive:unlock', (_event, password) => driveUnlock(password));
ipcMain.handle('drive:lock', (_event, password) => driveLock(password));
ipcMain.handle('drive:unlocked', () => driveUnlocked());
ipcMain.handle('drive:encrypt', (_event, id, folder) => encryptDriveFile(id, folder));
ipcMain.handle('drive:decrypt', (_event, id, folder) => decryptDriveFile(id, folder));
ipcMain.handle('drive:lockFolder', (_event, folder) => lockFolder(folder));
ipcMain.handle('drive:unlockFolder', (_event, folder) => unlockFolder(folder));
ipcMain.handle('drive:readBytes', (_event, id, folder) => readDriveFileBytes(id, folder));
ipcMain.handle('drive:saveText', (_event, name, content, folder) => saveTextFile(name, content, folder));
const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.env.ROTUR_TEST !== '1') app.on('second-instance', () => {
    if (!window) createWindow();
    else {
      window.show();
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  let backupTimer = null;
  function startBackupScheduler() {
    if (backupTimer) clearInterval(backupTimer);
    const s = loadSettings();
    if (!s.backupEnabled) return;
    const ms = (s.intervalHours || 1) * 3600000;
    backupTimer = setInterval(() => { runBackup().catch(() => {}); }, ms);
  }
  app.whenReady().then(() => {
    restoreSession();
    // warm the file index so the first listing feels instant
    allEntries().catch(() => {});
    startBackupScheduler();
    if (!NOGUI) buildMenu('Rotur Drive');
    registerAuthIpc({ getWindow: () => window });
    if (NOGUI) {
      // headless: mount and stay alive, no window
      const script = path.join(dirname, 'mount-rotur.mjs');
      const mount = path.join(process.env.HOME || '', 'RoturDrive');
      try { spawn('node', [script, mount], { detached: true, stdio: 'ignore' }).unref(); } catch {}
      return;
    }
    createWindow();
  });
  app.on('before-quit', () => { app.isQuitting = true; });
app.on('window-all-closed', () => {
    // keep running in background (like Google Drive) so the mount stays alive
    // quit only via the menu/quit action
  });
}

process.on("SIGINT", () => app.quit());
process.on("SIGTERM", () => app.quit());
