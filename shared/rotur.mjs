// Shared Rotur auth + API access for every app in the suite.
// One account token is stored once, so signing in to any app signs in the whole suite.
import { app, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const API_BASE = (process.env.ROTUR_API_BASE || 'https://api.rotur.dev').replace(/\/+$/, '');
export const AUTH_BASE = (process.env.ROTUR_AUTH_BASE || 'https://rotur.dev').replace(/\/+$/, '');
const APP_NAME = 'Rotur Suite';

// Drive and Notes work inside a "drive" folder on the account, so the suite needs file access.
export const REQUESTED_PERMISSIONS = ['account:view', 'files:view', 'files:manage', 'mail:read', 'mail:send', 'validators:generate'];

let session = null;
let link = null;

function sessionFile() {
  return (
    process.env.ROTUR_SUITE_SESSION ||
    path.join(os.homedir(), '.config', 'rotur-suite', 'session.json')
  );
}

export function restoreSession() {
  try {
    const raw = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
    session = typeof raw?.token === 'string' && raw.token.startsWith('rotur_st_') ? raw : null;
  } catch {
    session = null;
  }
  return session;
}

export function isSignedIn() {
  return Boolean(session?.token);
}

export function currentToken() {
  return session?.token || null;
}

function persist() {
  const file = sessionFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(session, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* best effort */
  }
}

export async function startLink() {
  const query = new URLSearchParams({
    name: APP_NAME,
    permissions: REQUESTED_PERMISSIONS.join(','),
  });
  const response = await fetch(`${API_BASE}/v3/link/code?${query}`, {
    headers: { Accept: 'application/json' },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.code) {
    throw new Error(data.error || `Rotur could not create a link code (${response.status})`);
  }
  link = {
    code: data.code,
    url: `${AUTH_BASE}/auth?link_code=${encodeURIComponent(data.code)}`,
    expiresAt: Date.now() + (data.expires_in ?? 600) * 1000,
  };
  return { ...link };
}

export async function pollLink() {
  if (!link) return { state: 'idle' };
  if (Date.now() > link.expiresAt) {
    link = null;
    return { state: 'expired' };
  }
  let response;
  try {
    response = await fetch(`${API_BASE}/v3/link/user?code=${encodeURIComponent(link.code)}`, {
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    return { state: 'pending', softError: String(error?.message || error) };
  }
  if (response.status === 404) return { state: 'pending' };

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    link = null;
    return { state: 'error', error: data.error || `Rotur answered ${response.status}` };
  }
  if (!data.linked || !data.token) return { state: 'pending' };

  session = { token: data.token, savedAt: new Date().toISOString() };
  persist();
  link = null;
  return { state: 'linked' };
}

export function cancelLink() {
  link = null;
}

export function signOut() {
  session = null;
  try {
    fs.rmSync(sessionFile(), { force: true });
  } catch {
    /* best effort */
  }
}

// Raw fetch against the Rotur API with the account token attached.
export async function apiFetch(apiPath, { method = 'GET', body, contentType, raw = false } = {}) {
  if (!session?.token) {
    return new Response(JSON.stringify({ code: 'auth_missing', error: 'Sign in first' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const headers = { Authorization: `Bearer ${session.token}`, Accept: raw ? '*/*' : 'application/json' };
  if (contentType) headers['Content-Type'] = contentType;

  return fetch(API_BASE + apiPath, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export async function apiJson(apiPath, options) {
  const response = await apiFetch(apiPath, options);
  const text = await response.text();
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* keep raw text */
  }
  return { ok: response.ok, status: response.status, body };
}

export function isSafeUrl(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

// Shared IPC surface every suite app exposes to its renderer.
export function registerAuthIpc({ getWindow }) {
  ipcMain.handle('auth:signed-in', () => isSignedIn());
  ipcMain.handle('auth:start', () => startLink());
  ipcMain.handle('auth:poll', () => pollLink());
  ipcMain.handle('auth:cancel', () => cancelLink());
  ipcMain.handle('auth:sign-out', () => {
    signOut();
    return { signedIn: false };
  });

  ipcMain.handle('api:call', async (_event, method, apiPath, body) => {
    const verb = String(method || 'GET').toUpperCase();
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(verb)) throw new Error('Unsupported method');
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/v3/')) {
      throw new Error('Only relative /v3 paths can be called');
    }
    const started = Date.now();
    const result = await apiJson(apiPath, {
      method: verb,
      body,
      contentType: body === undefined ? undefined : 'application/json',
    });
    return { ...result, ms: Date.now() - started };
  });

  ipcMain.handle('shell:open', async (_event, url) => {
    if (!isSafeUrl(url)) throw new Error('Only https links can be opened');
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    authBase: AUTH_BASE,
    packaged: app.isPackaged,
    permissions: REQUESTED_PERMISSIONS,
  }));

  ipcMain.handle('session:identity', async () => {
    const me = await apiJson('/v3/me');
    return me.ok ? { username: me.body?.username, displayName: me.body?.display_name } : null;
  });

  ipcMain.handle('app:close', () => {
    const window = getWindow();
    if (window) window.close();
    return true;
  });

  // Devices that need to run a protocol in the renderer (Beam) can ask for the token.
  ipcMain.handle('auth:token', () => session?.token || null);

  // Generic allowlisted service call for Rotur's own services (mail, gate, ...).
  // Probe which parts of the requested permission set the token actually holds.
  ipcMain.handle('permissions:check', async () => {
    const probes = {
      'account:view': '/v3/me',
      'account:settings': '/v3/me/privacy',
      'account:email': '/v3/me/emails',
      'files:view': '/v3/files/index',
      'notifications:view': '/v3/notifications',
      'friends:view': '/v3/friends',
    };
    const granted = [];
    const missing = [];
    for (const [permission, apiPath] of Object.entries(probes)) {
      const result = await apiJson(apiPath);
      if (result.ok) granted.push(permission);
      else if (result.body?.code === 'permission_missing') missing.push(permission);
    }
    // rMail speaks for the mail permissions.
    try {
      const token = session?.token;
      if (token) {
        const mail = await fetch('https://mail.rotur.dev/api/v1/me', {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
        const body = await mail.json().catch(() => ({}));
        if (mail.ok) { granted.push('mail:read', 'mail:send'); }
        else if (body?.error?.code === 'permission_missing' || body?.code === 'permission_missing') { missing.push('mail:read', 'mail:send'); }
      }
    } catch { /* mail service unreachable: assume granted */ }
    // Making a throwaway validator proves validators:generate.
    try {
      const token = session?.token;
      if (token) {
        const probe = await fetch(`${API_BASE}/v3/validators`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: 'rotur-suite-permission-probe' }),
        });
        const body = await probe.json().catch(() => ({}));
        if (probe.ok) granted.push('validators:generate');
        else if (body?.code === 'permission_missing') missing.push('validators:generate');
      }
    } catch { /* ignore */ }
    const requested = REQUESTED_PERMISSIONS.filter((p) => p in probes || p === 'mail:read' || p === 'mail:send' || p === 'validators:generate');
    return { requested, granted, missing, known: Object.keys(probes) };
  });

  ipcMain.handle('service:call', async (_event, request) => {
    const { url, method = 'GET', headers = {}, body } = request || {};
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error('Bad service URL'); }
    const allowed = ['mail.rotur.dev', 'gate.rotur.dev', 'api.rotur.dev'];
    if (!allowed.includes(parsed.hostname)) throw new Error('That service is not allowed');
    const started = Date.now();
    const response = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let payload = text;
    try { payload = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    return { ok: response.ok, status: response.status, body: payload, ms: Date.now() - started };
  });
}
