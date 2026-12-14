// Rotur Gate — manage short links on gate.rotur.dev with a Rotur account.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_BASE, currentToken, isSafeUrl, registerAuthIpc, restoreSession } from '../../shared/rotur.mjs';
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

app.setPath('userData', path.join(app.getPath('appData'), 'Rotur Gate'));

const GATE = 'https://gate.rotur.dev';
let session = null;
let sessionTime = 0;

async function makeValidator() {
  const token = currentToken();
  if (!token) throw new Error('Sign in first');
  const response = await fetch(`${API_BASE}/v3/validators`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ key: 'rotur-gate' }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.validator) {
    throw new Error(data.error || `Rotur refused a Gate validator (${response.status})`);
  }
  return data.validator;
}

function sessionFromCookies(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  for (const cookie of cookies) {
    const match = /session_id=([^;]+)/.exec(cookie);
    if (match) return match[1];
  }
  return null;
}

async function gateSession(force = false) {
  if (!force && session && Date.now() - sessionTime < 30 * 60 * 1000) return session;
  const validator = await makeValidator();

  // Gate's deployed handler reads the validator from the querystring and replies
  // with a session cookie; accept a JSON session_id too in case it adds one.
  const attempts = [
    { method: 'GET', url: `${GATE}/api/auth?v=${encodeURIComponent(validator)}` },
    { method: 'POST', url: `${GATE}/api/auth?v=${encodeURIComponent(validator)}`, body: '{}' },
    { method: 'POST', url: `${GATE}/api/auth`, body: JSON.stringify({ validator }) },
    { method: 'POST', url: `${GATE}/api/auth`, body: JSON.stringify({ v: validator }) },
  ];
  let lastError = 'Gate refused the sign-in';
  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, {
        method: attempt.method,
        headers: {
          Accept: 'application/json',
          ...(attempt.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: attempt.body,
      });
      const fromCookie = sessionFromCookies(response);
      const text = await response.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* ignore */ }
      const found = fromCookie || body?.session_id || body?.sessionId;
      if (response.ok && found) {
        session = found;
        sessionTime = Date.now();
        return session;
      }
      lastError = body?.error || lastError;
    } catch (error) {
      lastError = error?.message || lastError;
    }
  }
  throw new Error(lastError);
}

async function gateRequest(method, gatePath, params) {
  const query = params && Object.keys(params).length ? '?' + new URLSearchParams(params).toString() : '';
  const url = `${GATE}${gatePath}${query}`;
  let secret = await gateSession();
  let response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
  });
  if (response.status === 401) {
    secret = await gateSession(true);
    response = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    });
  }
  const text = await response.text();
  let body = text;
  try { body = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { ok: response.ok, status: response.status, body };
}

let window = null;

function createWindow() {
  window = new BrowserWindow({
    width: 900, height: 680, minWidth: 660, minHeight: 480,
    backgroundColor: '#111', title: 'Rotur Gate',
    icon: path.join(root, 'build', 'gate', 'icon.png'),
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

ipcMain.handle('gate:request', (_event, method, gatePath, params) =>
  gateRequest(method || 'GET', gatePath, params || {}));

const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  if (process.env.ROTUR_TEST !== '1') app.on('second-instance', () => {
    if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
  });
  app.whenReady().then(() => {
    restoreSession();
    buildMenu('Rotur Gate');
    registerAuthIpc({ getWindow: () => window });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
