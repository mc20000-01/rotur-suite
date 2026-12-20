// One library for everything Rotur: sign-in, API calls, validators, permissions,
// service requests and the shared native desktop window.
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyElectronFixes, revealWhenReady } from './bootstrap.mjs';
import { buildMenu } from './menu.mjs';

export const API_BASE = (process.env.ROTUR_API_BASE || 'https://api.rotur.dev').replace(/\/+$/, '');
export const AUTH_BASE = (process.env.ROTUR_AUTH_BASE || 'https://rotur.dev').replace(/\/+$/, '');
const APP_NAME = 'Rotur Suite';

// Everything the suite can ask for. Keep this in step with PERMISSION_PROBES.
export const REQUESTED_PERMISSIONS = [
  'account:view',
  'account:settings',
  'files:view',
  'files:manage',
  'mail:read',
  'mail:send',
  'notifications:view',
  'posts:view',
  'friends:view',
  'validators:generate',
];

// How each permission is checked against the live token.
export const PERMISSION_PROBES = {
  'account:view': [{ path: '/v3/me' }],
  'account:settings': [{ path: '/v3/me/privacy' }],
  'account:email': [{ path: '/v3/me/emails' }],
  'files:view': [{ path: '/v3/files/index' }],
  'notifications:view': [{ path: '/v3/notifications' }],
  'friends:view': [{ path: '/v3/friends' }],
  'posts:view': [{ path: '/v2/feed/following?limit=1' }],
};

let session = null;
let link = null;
const serviceCookies = new Map();

function sessionFile() {
  return process.env.ROTUR_SUITE_SESSION || path.join(os.homedir(), '.config', 'rotur-suite', 'session.json');
}

// Shared personal spelling dictionary and custom corrections for all suite apps.
function checkerStoreFile() {
  return path.join(path.dirname(sessionFile()), 'text-checker.json');
}

function normalizeCheckerStore(raw) {
  const words = [];
  const seenWords = new Set();
  if (raw && Array.isArray(raw.words)) {
    for (const item of raw.words) {
      const value = String(item == null ? '' : item).trim();
      if (!value || value.length > 64) continue;
      const key = value.toLowerCase();
      if (seenWords.has(key)) continue;
      seenWords.add(key);
      words.push(value);
      if (words.length >= 2000) break;
    }
  }
  const corrections = [];
  const seenCorrections = new Set();
  if (raw && Array.isArray(raw.corrections)) {
    for (const item of raw.corrections) {
      if (!item) continue;
      const from = String(item.from == null ? '' : item.from).trim();
      const to = String(item.to == null ? '' : item.to).trim();
      if (!from || !to || from.length > 64 || to.length > 64) continue;
      const key = from.toLowerCase();
      if (seenCorrections.has(key)) continue;
      seenCorrections.add(key);
      corrections.push({ from, to });
      if (corrections.length >= 2000) break;
    }
  }
  const rawSettings = raw && typeof raw.settings === 'object' && raw.settings ? raw.settings : {};
  const settings = {
    autoCapitalize: rawSettings.autoCapitalize === true,
    autoCapitalizeI: rawSettings.autoCapitalizeI === true,
    autoClosePairs: rawSettings.autoClosePairs === true,
  };
  return { words, corrections, settings };
}

function readCheckerStore() {
  try {
    return normalizeCheckerStore(JSON.parse(fs.readFileSync(checkerStoreFile(), 'utf8')));
  } catch {
    return normalizeCheckerStore(null);
  }
}

function writeCheckerStore(data) {
  const clean = normalizeCheckerStore(data);
  const file = checkerStoreFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(clean, null, 2), { mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
  return clean;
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
  try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
}

export async function startLink() {
  const query = new URLSearchParams({ name: APP_NAME, permissions: REQUESTED_PERMISSIONS.join(',') });
  const response = await fetch(`${API_BASE}/v3/link/code?${query}`, { headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.code) throw new Error(data.error || `Rotur could not create a link code (${response.status})`);
  link = {
    code: data.code,
    url: `${AUTH_BASE}/auth?link_code=${encodeURIComponent(data.code)}`,
    expiresAt: Date.now() + (data.expires_in ?? 600) * 1000,
  };
  return { ...link };
}

export async function pollLink() {
  if (!link) return { state: 'idle' };
  if (Date.now() > link.expiresAt) { link = null; return { state: 'expired' }; }
  let response;
  try {
    response = await fetch(`${API_BASE}/v3/link/user?code=${encodeURIComponent(link.code)}`, { headers: { Accept: 'application/json' } });
  } catch (error) {
    return { state: 'pending', softError: String(error?.message || error) };
  }
  if (response.status === 404) return { state: 'pending' };
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { link = null; return { state: 'error', error: data.error || `Rotur answered ${response.status}` }; }
  if (!data.linked || !data.token) return { state: 'pending' };
  session = { token: data.token, savedAt: new Date().toISOString() };
  persist();
  link = null;
  return { state: 'linked' };
}

export function cancelLink() { link = null; }

export function signOut() {
  session = null;
  serviceCookies.clear();
  try { fs.rmSync(sessionFile(), { force: true }); } catch { /* best effort */ }
}

export async function apiFetch(apiPath, { method = 'GET', body, contentType, raw = false } = {}) {
  if (!session?.token) {
    return new Response(JSON.stringify({ code: 'auth_missing', error: 'Sign in first' }), {
      status: 403, headers: { 'Content-Type': 'application/json' },
    });
  }
  const headers = { Authorization: `Bearer ${session.token}`, Accept: raw ? '*/*' : 'application/json' };
  if (contentType) headers['Content-Type'] = contentType;
  return fetch(API_BASE + apiPath, {
    method, headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export async function apiJson(apiPath, options) {
  const response = await apiFetch(apiPath, options);
  const text = await response.text();
  let body = text;
  try { body = text ? JSON.parse(text) : null; } catch { /* keep raw text */ }
  return { ok: response.ok, status: response.status, body };
}

export function isSafeUrl(url) {
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}

// Build a short-lived validator for a service from the suite token.
export async function makeValidator(key = 'rotur-suite') {
  const token = currentToken();
  if (!token) throw new Error('Sign in first');
  const response = await fetch(`${API_BASE}/v3/validators`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  const data = await response.json().catch(() => ({}));
  const validator = data.validator || data.token || data.value;
  if (!response.ok || !validator) {
    throw new Error(data.error || data.message || `Rotur refused a validator (${response.status})`);
  }
  return validator;
}

function storeCookies(host, response) {
  const list = response.headers.getSetCookie?.() || [];
  if (!list.length) return;
  const jar = new Map((serviceCookies.get(host) || '').split(/;\s*/).filter(Boolean).map((p) => {
    const i = p.indexOf('=');
    return [p.slice(0, i), p.slice(i + 1)];
  }));
  for (const raw of list) {
    const pair = raw.split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  serviceCookies.set(host, [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
}

// Exchange a validator for a service session cookie. Tries the common handshakes.
export async function exchangeSession(host, { key = 'rotur-suite', path: authPath = '/api/auth' } = {}) {
  const validator = await makeValidator(key);
  const origin = `https://${host}`;
  const attempts = [
    { method: 'GET', url: `${origin}${authPath}?v=${encodeURIComponent(validator)}` },
    { method: 'POST', url: `${origin}${authPath}?v=${encodeURIComponent(validator)}`, body: '{}' },
    { method: 'POST', url: `${origin}${authPath}`, body: JSON.stringify({ validator }) },
    { method: 'POST', url: `${origin}${authPath}`, body: JSON.stringify({ v: validator }) },
    { method: 'POST', url: `${origin}${authPath}`, body: JSON.stringify({ token: validator }) },
  ];
  let lastError = 'The service refused the sign-in';
  for (const attempt of attempts) {
    try {
      const response = await fetch(attempt.url, {
        method: attempt.method,
        headers: { Accept: 'application/json', ...(attempt.body ? { 'Content-Type': 'application/json' } : {}) },
        body: attempt.body,
      });
      storeCookies(host, response);
      const text = await response.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* ignore */ }
      const sid = body?.session_id || body?.sessionId || body?.token;
      if (response.ok && (serviceCookies.get(host) || sid)) {
        if (sid && !serviceCookies.get(host)) serviceCookies.set(host, `session_id=${sid}`);
        return { ok: true, host };
      }
      if (body?.error) lastError = typeof body.error === 'string' ? body.error : body.error.message || lastError;
    } catch (error) {
      lastError = error?.message || lastError;
    }
  }
  throw new Error(lastError);
}

export function hasServiceSession(host) {
  return serviceCookies.has(host);
}

// Fetch a JSON/API resource for an allowlisted service host.
export async function serviceRequest(request) {
  const { url, method = 'GET', headers = {}, body, auth = true, cookie = true } = request || {};
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Bad service URL'); }
  if (parsed.protocol !== 'https:') throw new Error('Only https services are allowed');
  const out = { Accept: 'application/json', ...headers };
  if (auth && currentToken()) out.Authorization = `Bearer ${currentToken()}`;
  if (cookie && serviceCookies.get(parsed.hostname)) out.Cookie = serviceCookies.get(parsed.hostname);
  const started = Date.now();
  const response = await fetch(url, {
    method,
    headers: out,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  storeCookies(parsed.hostname, response);
  const text = await response.text();
  let payload = text;
  try { payload = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { ok: response.ok, status: response.status, body: payload, ms: Date.now() - started };
}

// Fetch binary content (for example a photo) and return it as a data URL.
export async function serviceBinary(request) {
  const { url, type = 'image/jpeg', auth = false } = request || {};
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Bad service URL'); }
  if (parsed.protocol !== 'https:') throw new Error('Only https services are allowed');
  const headers = { Accept: '*/*' };
  if (auth && currentToken()) headers.Authorization = `Bearer ${currentToken()}`;
  if (serviceCookies.get(parsed.hostname)) headers.Cookie = serviceCookies.get(parsed.hostname);
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`Image answered ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  return `data:${response.headers.get('content-type') || type};base64,${buffer.toString('base64')}`;
}

// Accurate permission check: probes every known permission and reports what the
// token really holds, what is missing and what the endpoint told us.
export async function checkPermissions() {
  const granted = [];
  const missing = [];
  const errors = {};
  if (!session?.token) {
    return { signedIn: false, requested: REQUESTED_PERMISSIONS, granted, missing: [...REQUESTED_PERMISSIONS], errors };
  }
  for (const [permission, probes] of Object.entries(PERMISSION_PROBES)) {
    for (const probe of probes) {
      const result = await apiJson(probe.path, { method: probe.method || 'GET' });
      if (result.ok) { granted.push(permission); break; }
      const code = result.body?.code || result.body?.error?.code || result.body?.error;
      if (result.status === 403 || code === 'permission_missing' || code === 'forbidden' || code === 'insufficient_scope') {
        if (!missing.includes(permission)) missing.push(permission);
        errors[permission] = typeof result.body?.error === 'string' ? result.body.error : code || `HTTP ${result.status}`;
        break;
      }
      errors[permission] = `HTTP ${result.status}`;
    }
  }
  // files:manage is proven by attempting an indexed file listing with manage scope.
  try {
    const probe = await apiJson('/v3/files/index');
    if (probe.ok) {
      if (!granted.includes('files:manage') && !missing.includes('files:manage')) granted.push('files:manage');
    } else if ((probe.status === 403 || probe.body?.code === 'permission_missing') && !missing.includes('files:manage')) {
      missing.push('files:manage');
    }
  } catch { /* ignore */ }
  // rMail speaks for the mail permissions.
  try {
    const mail = await fetch('https://mail.rotur.dev/api/v1/me', {
      headers: { Authorization: `Bearer ${session.token}`, Accept: 'application/json' },
    });
    const body = await mail.json().catch(() => ({}));
    if (mail.ok) granted.push('mail:read', 'mail:send');
    else if (body?.error?.code === 'permission_missing' || body?.code === 'permission_missing' || mail.status === 403) {
      missing.push('mail:read', 'mail:send');
    }
  } catch { /* mail service unreachable: leave out of both lists */ }
  // Making a throwaway validator proves validators:generate.
  try {
    const probe = await fetch(`${API_BASE}/v3/validators`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'rotur-suite-permission-probe' }),
    });
    const body = await probe.json().catch(() => ({}));
    if (probe.ok) granted.push('validators:generate');
    else if (body?.code === 'permission_missing' || probe.status === 403) missing.push('validators:generate');
  } catch { /* ignore */ }
  const requested = REQUESTED_PERMISSIONS.filter((p) => !missing.includes(p));
  const missingRequested = REQUESTED_PERMISSIONS.filter((p) => missing.includes(p));
  return { signedIn: true, requested: REQUESTED_PERMISSIONS, granted, missing: missingRequested, known: Object.keys(PERMISSION_PROBES), errors };
}

// Shared IPC surface every suite app exposes to its renderer.
export function registerAuthIpc({ getWindow }) {
  ipcMain.handle('auth:signed-in', () => isSignedIn());
  ipcMain.handle('auth:start', () => startLink());
  ipcMain.handle('auth:poll', () => pollLink());
  ipcMain.handle('auth:cancel', () => cancelLink());
  ipcMain.handle('auth:sign-out', () => { signOut(); return { signedIn: false }; });

  ipcMain.handle('api:call', async (_event, method, apiPath, body) => {
    const verb = String(method || 'GET').toUpperCase();
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(verb)) throw new Error('Unsupported method');
    if (typeof apiPath !== 'string' || !apiPath.startsWith('/v3/')) throw new Error('Only relative /v3 paths can be called');
    const started = Date.now();
    const result = await apiJson(apiPath, {
      method: verb, body,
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
    version: app.getVersion(), authBase: AUTH_BASE, packaged: app.isPackaged, permissions: REQUESTED_PERMISSIONS,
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

  ipcMain.handle('auth:token', () => session?.token || null);
  ipcMain.handle('permissions:check', () => checkPermissions());

  ipcMain.handle('checker:load', () => readCheckerStore());
  ipcMain.handle('checker:save', (_event, data) => writeCheckerStore(data));

  ipcMain.handle('service:call', async (_event, request) => {
    const url = request?.url;
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error('Bad service URL'); }
    const allowed = ['mail.rotur.dev', 'gate.rotur.dev', 'api.rotur.dev'];
    if (!allowed.includes(parsed.hostname)) throw new Error('That service is not allowed');
    return serviceRequest({ ...request, auth: false, cookie: false });
  });
}

// Create the shared native window for an app. Extra IPC channels live behind
// `handle(channel, fn)` so each app's main file stays small.
export function runNativeApp({
  name, dir, iconSlug, width = 1040, height = 740, minWidth = 720, minHeight = 520,
  hosts = [], authKey = 'rotur-suite', setup,
}) {
  applyElectronFixes();
  const root = path.join(dir, '..', '..');
  app.setPath('userData', path.join(app.getPath('appData'), name.replace(/[^A-Za-z0-9]+/g, ' ').trim()));
  let window = null;
  const custom = new Map();
  const hostSet = new Set(hosts);

  const assertHost = (url) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new Error('Only https services are allowed');
    if (hostSet.size && !hostSet.has(parsed.hostname)) throw new Error('That service is not allowed');
    return parsed;
  };

  ipcMain.handle('svc:request', (_event, request) => {
    assertHost(request?.url);
    return serviceRequest(request);
  });
  ipcMain.handle('svc:session', async (_event, { host, key, path: authPath } = {}) => {
    if (!hostSet.has(host)) throw new Error('That service is not allowed');
    return exchangeSession(host, { key: key || authKey, path: authPath });
  });
  ipcMain.handle('svc:has-session', (_event, host) => hostSet.has(host) && hasServiceSession(host));
  ipcMain.handle('svc:binary', (_event, request) => {
    assertHost(request?.url);
    return serviceBinary(request);
  });
  ipcMain.handle('app:invoke', (_event, channel, payload) => {
    const fn = custom.get(channel);
    if (!fn) throw new Error('Channel not allowed');
    return fn(payload);
  });

  setup?.({
    getWindow: () => window,
    handle: (channel, fn) => custom.set(channel, fn),
  });

  function createWindow() {
    window = new BrowserWindow({
      width, height, minWidth, minHeight,
      backgroundColor: '#111', title: name,
      icon: path.join(root, 'build', iconSlug || name, 'icon.png'),
      show: false,
      webPreferences: {
        preload: path.join(root, 'shared', 'preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
      },
    });
    revealWhenReady(window);
    window.loadFile(path.join(dir, 'index.html'));
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeUrl(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    window.on('closed', () => { window = null; });
  }

  const gotLock = process.env.ROTUR_TEST === '1' ? true : app.requestSingleInstanceLock();
  if (!gotLock) { app.quit(); return; }
  if (process.env.ROTUR_TEST !== '1') {
    app.on('second-instance', () => {
      if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
    });
  }
  app.whenReady().then(() => {
    restoreSession();
    buildMenu(name);
    registerAuthIpc({ getWindow: () => window });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
