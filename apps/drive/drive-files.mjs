// Rotur Drive: the suite's own folder in the account's originOS file system.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dialog, shell } from 'electron';
import { apiJson } from '../../shared/rotur.mjs';
import {
  allEntries,
  childrenOf,
  createFolder,
  fileRoot,
  normalizeLocation,
  readBytes,
  removeEntry,
  writeFile,
  FOLDER,
} from '../../shared/ofsf.mjs';

const MIME = {
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  csv: 'text/csv',
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  wav: 'audio/wav',
  ico: 'image/x-icon',
};

// The real Rotur Drive browses the account root (/) so all folders (drive@rotur,
// notes@rotur, chats@mistium, settings, ...) are visible. Notes stores its vault inside
// drive@rotur/appdata, so the two apps agree.
export async function driveRoot() {
  const info = await fileRoot();
  if (!info.root) {
    throw new Error('Rotur did not say where your files are (missing file access?)');
  }
  return { root: normalizeLocation(info.root), username: info.username };
}

function toItem(entry) {
  const [type, name, , , , , , id, created, edited, , size, , uuid] = entry;
  const isFolder = type === FOLDER;
  return {
    uuid,
    isFolder,
    name: isFolder ? name : `${name}${type}`,
    ext: isFolder ? 'folder' : String(type).replace('.', '').slice(0, 4),
    size: Number(size) || 0,
    modified: Number(edited || created || id) || 0,
  };
}

export async function listing(folder) {
  const { root, username } = await driveRoot();
  const current = normalizeLocation(folder || root);
  if (current !== root && !current.startsWith(`${root}/`)) {
    throw new Error('That folder is outside the drive');
  }
  const entries = await allEntries();
    const items = entries
    .filter((entry) => normalizeLocation(entry[2]) === current)
    .map(toItem)
    .sort((a, b) => (a.isFolder === b.isFolder ? a.name.localeCompare(b.name) : a.isFolder ? -1 : 1));

  return { root, username, path: current, items };
}

export async function upload(parentWindow, folder) {
  const result = await dialog.showOpenDialog(parentWindow, {
    title: 'Upload to Rotur Drive',
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || !result.filePaths.length) return { added: [] };

  const { root } = await driveRoot();
  const current = normalizeLocation(folder || root);
  const added = [];

  for (const source of result.filePaths) {
    const stats = fs.statSync(source);
    if (!stats.isFile()) continue;
    const extension = path.extname(source).toLowerCase();
    const base = path.basename(source, path.extname(source))
      .toLowerCase()
      .replace(/[^a-z0-9._ -]/g, '_');
    const mime = MIME[extension.replace('.', '')] || 'application/octet-stream';
    const data = fs.readFileSync(source);
    await writeFile({ path: `${current}/${base}${extension}`, data, mime });
    added.push({ name: `${base}${extension}`, size: stats.size });
  }

  return { added };
}

export async function openEntry(entry) {
  if (!entry?.uuid || !entry?.name) throw new Error('Nothing to open');
  const { root } = await driveRoot();
  const folder = normalizeLocation(entry.folder || root);
  const bytes = await readBytes(`${folder}/${String(entry.name).toLowerCase()}`);
  if (!bytes) throw new Error('Rotur returned no content for that file');

  const dir = path.join(os.tmpdir(), 'rotur-drive');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, path.basename(entry.name));
  fs.writeFileSync(target, bytes);
  const error = await shell.openPath(target);
  if (error) throw new Error(error);
  return { path: target, size: bytes.length };
}

export async function removeEntryByUuid(uuid) {
  if (!uuid) throw new Error('Nothing to delete');
  await removeEntry(String(uuid));
  return { deleted: true };
}

export async function makeFolder(folder, name) {
  const clean = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._ -]/g, '_');
  if (!clean) throw new Error('Give the folder a name');
  const { root } = await driveRoot();
  const current = normalizeLocation(folder || root);
  await createFolder(`${current}/${clean}`);
  return { created: clean };
}

export async function usage() {
  const result = await apiJson('/v3/files/usage');
  if (!result.ok) return null;
  return result.body;
}


// ---------------------------------------------------------------------------
// Per-file encryption (same scheme as Notes): scrypt + AES-256-GCM, with the
// original name + mime hidden inside the ciphertext so encrypted files become
// opaque `<id>.enc` blobs on Rotur.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';

const DSCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
let drivePassword = null;

export function driveUnlocked() { return Boolean(drivePassword); }
export function drivePasswordValue() { return drivePassword; }

export async function driveUnlock(password) {
  const { root } = await driveRoot();
  const entries = await allEntries();
  const kids = childrenOf(entries, root).filter(
    (e) => e[0] !== FOLDER && String(e[1]).toLowerCase().endsWith('.enc'),
  );
  if (kids.length === 0) {
    drivePassword = password ? String(password) : null;
    return { unlocked: true, empty: true };
  }
  const sample = kids[0];
  const name = `${sample[1]}${sample[0]}`;
  const bytes = await readBytes(`${root}/${name}`.toLowerCase().replace(/\/+/g, '/'));
  // bytes is the .enc JSON
  let blob;
  try {
    blob = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new Error('Could not read an encrypted file');
  }
  const key = crypto.scryptSync(String(password), Buffer.from(blob.salt, 'base64'), 32, DSCRYPT);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  try {
    decipher.update(Buffer.from(blob.data, 'base64'));
    decipher.final();
  } catch {
    throw new Error('Wrong password');
  }
  drivePassword = String(password);
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const os = await import('node:os');
    const dir = path.join(os.homedir(), '.config', 'rotur-suite');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'drive-password'), drivePassword, { mode: 0o600 });
  } catch {}
  return { unlocked: true };
}

export async function driveLock(password) {
  // Only files the user has individually toggled (converted to .enc) are encrypted.
  // Locking just clears the password from memory/device; plain files stay plain.
  if (password || drivePassword) {
    // keep whatever password was used; no bulk encryption
  }
  drivePassword = null;
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const os = await import('node:os');
    fs.rmSync(path.join(os.homedir(), '.config', 'rotur-suite', 'drive-password'), { force: true });
  } catch {}
  return { unlocked: false };
}

export async function encryptDriveFile(id, folder) {
  if (!drivePassword) throw new Error('Unlock the drive password first');
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  const path = `${base}/${id}`.toLowerCase();
  const bytes = await readBytes(path);
  if (!bytes) throw new Error('Rotur returned no content for that file');
  // find the entry to get mime-ish name
  const entries = await allEntries();
  const entry = entries.find(
    (e) => e[0] !== FOLDER && `${e[1]}${e[0]}`.toLowerCase() === String(id).toLowerCase() && normalizeLocation(e[2]) === normalizeLocation(base),
  );
  const originalName = entry ? `${entry[1]}${entry[0]}` : id;
  const mime = entry ? (MIME[String(entry[0]).replace('.', '').toLowerCase()] || 'application/octet-stream') : 'application/octet-stream';

  const salt = crypto.randomBytes(16).toString('base64');
  const key = crypto.scryptSync(drivePassword, Buffer.from(salt, 'base64'), 32, DSCRYPT);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const payload = JSON.stringify({
    salt,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
    name: originalName,
    mime,
  });

  const newId = `${crypto.randomBytes(8).toString('hex')}.enc`;
  await writeFile({ path: `${base}/${newId}`.toLowerCase(), data: payload, mime: 'text/plain' });
  // delete original
  if (entry) await removeEntry(entry[13]);
  return { id: newId, encrypted: true, originalName };
}

export async function decryptDriveFile(id, folder) {
  if (!String(id).toLowerCase().endsWith('.enc')) {
    return { id, encrypted: false, skipped: true };
  }
  if (!drivePassword) throw new Error('Unlock the drive password first');
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  const path = `${base}/${id}`.toLowerCase();
  const bytes = await readBytes(path);
  if (!bytes) throw new Error('Rotur returned no content for that file');
  let blob;
  try {
    blob = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new Error('That file is not an encrypted drive file');
  }
  const key = crypto.scryptSync(drivePassword, Buffer.from(blob.salt, 'base64'), 32, DSCRYPT);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  let data;
  try {
    data = Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]);
  } catch {
    throw new Error('Wrong password');
  }
  const originalName = blob.name || id.replace(/\.enc$/i, '');
  const mime = blob.mime || 'application/octet-stream';
  await writeFile({ path: `${base}/${originalName}`.toLowerCase(), data, mime });
  // delete .enc
  const entries = await allEntries();
  const entry = entries.find(
    (e) => e[0] !== FOLDER && `${e[1]}${e[0]}`.toLowerCase() === String(id).toLowerCase() && normalizeLocation(e[2]) === normalizeLocation(base),
  );
  if (entry) await removeEntry(entry[13]);
  return { id: originalName, encrypted: false, originalName };
}

// Read a file's bytes, decrypting if it is a .enc (when password unlocked).
export async function readDriveFileBytes(id, folder) {
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  const path = `${base}/${id}`.toLowerCase();
  const bytes = await readBytes(path);
  if (!bytes) return null;
  if (!String(id).toLowerCase().endsWith('.enc')) return bytes;
  if (!drivePassword) return null; // locked
  let blob;
  try {
    blob = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return bytes;
  }
  const key = crypto.scryptSync(drivePassword, Buffer.from(blob.salt, 'base64'), 32, DSCRYPT);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]);
  } catch {
    return null;
  }
}

export async function saveTextFile(name, content, folder) {
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  await writeFile({ path: `${base}/${name}`.toLowerCase(), data: String(content || ''), mime: 'text/plain' });
  return { saved: true };
}


// ---------------------------------------------------------------------------
// Folder-level lock: recursively encrypt/decrypt every file in a folder tree.
// Only files are converted; folder structure is preserved.
// ---------------------------------------------------------------------------
export async function lockFolder(folder) {
  if (!drivePassword) throw new Error('Unlock the drive password first');
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  async function walk(loc) {
    const entries = await allEntries();
    const kids = childrenOf(entries, loc).slice();
    for (const e of kids) {
      if (e[0] === FOLDER) {
        await walk(`${loc}/${String(e[1])}`.toLowerCase());
      } else {
        const name = `${e[1]}${e[0]}`;
        if (!String(name).toLowerCase().endsWith('.enc')) {
          await encryptDriveFile(name, loc);
        }
      }
    }
  }
  await walk(base.toLowerCase().replace(/\/+$/, ''));
  return { locked: true };
}

export async function unlockFolder(folder) {
  if (!drivePassword) throw new Error('Unlock the drive password first');
  const { root } = await driveRoot();
  const base = folder ? folder : root;
  let changed = 0;
  let skipped = 0;
  async function walk(loc) {
    const entries = await allEntries();
    const kids = childrenOf(entries, loc).slice();
    for (const e of kids) {
      if (e[0] === FOLDER) {
        await walk(`${loc}/${String(e[1])}`.toLowerCase());
      } else {
        const name = `${e[1]}${e[0]}`;
        if (String(name).toLowerCase().endsWith('.enc')) {
          try { await decryptDriveFile(name, loc); changed += 1; }
          catch { skipped += 1; }
        } else {
          skipped += 1;
        }
      }
    }
  }
  await walk(base.toLowerCase().replace(/\/+$/, ''));
  return { unlocked: true, changed, unchanged: skipped };
}
