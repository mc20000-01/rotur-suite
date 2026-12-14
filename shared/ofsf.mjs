// Minimal OriginFS (OFSF) client: the Rotur account's file system, as used by Drive
// and by Notes for its appdata vault.
import crypto from 'node:crypto';
import { apiFetch, apiJson } from './rotur.mjs';

export const FOLDER = '.folder';

export function newUuid() {
  return crypto.randomBytes(16).toString('hex');
}

function fail(result, fallback) {
  const body = result.body || {};
  const message = body.error || body.payload || fallback;
  const error = new Error(typeof message === 'string' ? message : fallback);
  error.code = body.code || `http_${result.status}`;
  error.status = result.status;
  return error;
}

function encodePath(path) {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

// path-index has no root field: the account root is the short folder under origin/.
function rootFromIndex(index, username) {
  if (!index) return null;
  const clean = Object.keys(index).map((key) => key.replace(/\.folder$/i, '').toLowerCase());
  const top = clean.filter((item) => item.split('/').length === 3 && item.startsWith('origin/')).sort();
  if (username) {
    const wanted = String(username).toLowerCase();
    const match = top.find((item) => item.split('/').pop() === wanted);
    if (match) return match;
  }
  return top[0] || null;
}

export async function fileRoot() {
  const result = await apiJson('/v3/files/path-index');
  if (!result.ok) throw fail(result, 'Rotur refused to read your files');
  const index = result.body?.index || null;
  const username = result.body?.username || null;
  return {
    root: result.body?.root || rootFromIndex(index, username),
    username,
    index,
  };
}

// /v3/files/index answers one flat run of 14-value entries (or nested arrays, depending
// on the deployment), so normalise both shapes.
let _entriesCache = null, _entriesTime = 0;
export async function allEntries(force = false) {
  if (!force && _entriesCache && Date.now() - _entriesTime < 30000) return _entriesCache;
  const result = await apiJson('/v3/files/index');
  if (!result.ok) throw fail(result, 'Rotur refused to list your files');
  const files = result.body?.files ?? result.body;
  if (!Array.isArray(files)) return [];
  const entries = (files.length && Array.isArray(files[0])) ? files : (() => { const e=[]; for (let i=0;i+14<=files.length;i+=14) e.push(files.slice(i,i+14)); return e; })();
  _entriesCache = entries;
  _entriesTime = Date.now();
  return entries;
}

export function invalidateEntries() { _entriesCache = null; _entriesTime = 0; }

export async function applyChanges(changes) {
  // The API wants {"updates": [...]}; keep fallbacks for other deployments.
  const bodies = [{ updates: changes }, changes, { payload: changes }];
  let last = null;
  for (const body of bodies) {
    last = await apiJson('/v3/files', {
      method: 'POST',
      body,
      contentType: 'application/json',
    });
    if (last.ok) { _entriesCache = null; _entriesTime = 0; return last.body; }
    if (last.status !== 400) break;
  }
  throw fail(last, 'Rotur refused that file change');
}

export function normalizeLocation(location) {
  return String(location || '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function entryPath(entry) {
  const [type, name, location] = entry;
  return `${normalizeLocation(location)}/${String(name).toLowerCase()}${type === FOLDER ? '' : String(type).toLowerCase()}`;
}

export function isFolder(entry) {
  return entry?.[0] === FOLDER;
}

export function childrenOf(entries, location) {
  const wanted = normalizeLocation(location);
  return entries.filter((entry) => normalizeLocation(entry[2]) === wanted);
}

export async function ensureFolder(root, segments) {
  let location = normalizeLocation(root);
  for (const raw of segments) {
    const name = raw.toLowerCase();
    let entries = await allEntries();
    const existing = childrenOf(entries, location).find(
      (entry) => entry[0] === FOLDER && String(entry[1]).toLowerCase() === name,
    );
    if (!existing) {
      const uuid = newUuid();
      const now = Date.now();
      const entry = [FOLDER, name, location, JSON.stringify([]), null, 0, 0, now, now, now, '', 0, [], uuid];
      await applyChanges([{ command: 'UUIDa', uuid, dta: entry }]);
    }
    location = `${location}/${name}`;
  }
  return location;
}

export async function entryAtPath(path) {
  const result = await apiJson(`/v3/files/by-path/${encodePath(normalizeLocation(path))}`);
  if (result.status === 404) return null;
  if (!result.ok) throw fail(result, 'Rotur refused to read that file');
  return result.body?.file || result.body;
}

export function decodeData(entry) {
  const value = entry?.[3];
  if (typeof value !== 'string') return '';
  const match = /^data:([^;]+)?;base64,(.*)$/s.exec(value);
  if (!match) return value;
  return Buffer.from(match[2], 'base64');
}

export async function readBytes(path) {
  const entry = await entryAtPath(path);
  if (!entry) return null;
  const decoded = decodeData(entry);
  if (decoded !== '') return Buffer.isBuffer(decoded) ? decoded : Buffer.from(decoded, 'utf8');
  // Content over 50 KB comes back empty from the light routes; pull the bytes instead.
  const response = await apiFetch(`/v3/files/${encodePath(String(entry[13]))}/content`, {
    raw: true,
  });
  if (!response.ok) return null;
  return Buffer.from(await response.arrayBuffer());
}

export async function readText(path) {
  const bytes = await readBytes(path);
  return bytes === null ? null : bytes.toString('utf8');
}

export async function writeFile({ path: target, data, mime = 'text/plain' }) {
  const normalized = normalizeLocation(target);
  const slash = normalized.lastIndexOf('/');
  const location = normalized.slice(0, slash);
  const base = normalized.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const type = dot > 0 ? base.slice(dot) : '';
  const name = dot > 0 ? base.slice(0, dot) : base;

  const isText = typeof data === 'string' && mime.startsWith('text/');
  const payload = isText ? data : `data:${mime};base64,${Buffer.from(data).toString('base64')}`;
  const size = isText ? Buffer.byteLength(data, 'utf8') : Buffer.byteLength(data);

  const entries = await allEntries();
  const existing = childrenOf(entries, location).find(
    (entry) => entry[0] !== FOLDER && String(entry[1]).toLowerCase() === name && String(entry[0]).toLowerCase() === type,
  );

  const now = Date.now();
  if (existing) {
    await applyChanges([
      { command: 'UUIDr', uuid: existing[13], idx: 4, dta: payload },
      { command: 'UUIDr', uuid: existing[13], idx: 12, dta: size },
      { command: 'UUIDr', uuid: existing[13], idx: 10, dta: now },
    ]);
    return { uuid: existing[13], updated: true };
  }

  const uuid = newUuid();
  const entry = [type, name, location, payload, null, 0, 0, now, now, now, '', size, [], uuid];
  await applyChanges([{ command: 'UUIDa', uuid, dta: entry }]);
  return { uuid, updated: false };
}

export async function removeEntry(uuid) {
  await applyChanges([{ command: 'UUIDd', uuid }]);
}

export async function createFolder(path) {
  const normalized = normalizeLocation(path);
  const slash = normalized.lastIndexOf('/');
  const location = normalized.slice(0, slash);
  const name = normalized.slice(slash + 1);
  const uuid = newUuid();
  const now = Date.now();
  const entry = [FOLDER, name, location, JSON.stringify([]), null, 0, 0, now, now, now, '', 0, [], uuid];
  await applyChanges([{ command: 'UUIDa', uuid, dta: entry }]);
  return uuid;
}
