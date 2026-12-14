// Notes are stored as real files in the Rotur account's `application data/notes@rotur`
// folder, the same folder the official Rotur Notes app uses. Each note is one file:
//   - unencrypted: `<name>.txt` with the plain text body
//   - encrypted:   `<id>.enc` whose body is { salt, iv, tag, data } (AES-256-GCM over
//                  { title, body }), so both the name and the contents are hidden on Rotur.
import crypto from 'node:crypto';
import {
  fileRoot,
  normalizeLocation,
  readText,
  writeFile,
  removeEntry,
  allEntries,
  childrenOf,
  entryAtPath,
  FOLDER,
} from '../../shared/ofsf.mjs';

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const KEY_LEN = 32;

let cache = { password: null };
let notesBase = null;

async function resolveBase() {
  if (notesBase) return notesBase;
  const info = await fileRoot();
  if (!info.root) throw new Error('Rotur did not say where your files are (missing file access?)');
  notesBase = `${normalizeLocation(info.root)}/application data/notes@rotur`;
  return notesBase;
}

function deriveKey(password, saltB64) {
  return crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), KEY_LEN, SCRYPT);
}

function encryptText(key, text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decryptText(key, blob) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]).toString('utf8');
}

export async function unlock(password) {
  const base = await resolveBase();
  const entries = await allEntries();
  const kids = childrenOf(entries, base).filter(
    (e) => e[0] !== FOLDER && String(e[0]).toLowerCase() === '.enc',
  );
  if (kids.length === 0) {
    cache.password = password ? String(password) : null;
    return { unlocked: true, empty: true };
  }
  const sample = kids[0];
  const name = `${sample[1]}${sample[0]}`;
  const text = await readText(`${base}/${name}`.toLowerCase());
  let blob;
  try {
    blob = JSON.parse(text);
  } catch {
    throw new Error('The notes file on Rotur could not be read');
  }
  const key = deriveKey(password, blob.salt);
  try {
    decryptText(key, blob);
  } catch {
    throw new Error('Wrong password');
  }
  cache.password = String(password);
  return { unlocked: true };
}

export async function listNotes({ password } = {}) {
  const base = await resolveBase();
  const entries = await allEntries();
  const kids = childrenOf(entries, base).filter((e) => e[0] !== FOLDER);
  const pw = password || cache.password;
  const items = [];
  for (const e of kids) {
    const ext = String(e[0]).toLowerCase();
    if (ext === '.json') continue; // tags.json and friends
    const baseName = String(e[1]);
    const fullName = `${baseName}${ext}`;
    const encrypted = ext === '.enc';
    let title = null;
    if (!encrypted) {
      title = baseName;
    } else if (pw) {
      try {
        const text = await readText(`${base}/${fullName}`.toLowerCase());
        const blob = JSON.parse(text);
        const key = deriveKey(pw, blob.salt);
        title = JSON.parse(decryptText(key, blob)).title;
      } catch {
        title = null;
      }
    }
    items.push({
      id: fullName,
      encrypted,
      locked: encrypted && title === null,
      title,
      updatedAt: Number(e[9] || e[8] || e[7]) || 0,
    });
  }
  items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return items;
}

export async function openNote(id, password) {
  const base = await resolveBase();
  const path = `${base}/${id}`.toLowerCase();
  const text = await readText(path);
  if (text === null) throw new Error('That note no longer exists');
  const ext = String(id).slice(String(id).lastIndexOf('.')).toLowerCase();
  if (ext !== '.enc') {
    const baseName = String(id).slice(0, String(id).lastIndexOf('.'));
    return { id, title: baseName, body: text, encrypted: false, updatedAt: Date.now() };
  }
  const pw = password || cache.password;
  if (!pw) throw new Error('A password is required to open this note');
  let blob;
  try {
    blob = JSON.parse(text);
  } catch {
    throw new Error('The notes file on Rotur could not be read');
  }
  const key = deriveKey(pw, blob.salt);
  let parsed;
  try {
    parsed = JSON.parse(decryptText(key, blob));
  } catch {
    throw new Error('Wrong password');
  }
  return { id, title: parsed.title, body: parsed.body, encrypted: true, updatedAt: Date.now() };
}

export async function saveNote({ id, title, body, encrypted, password }) {
  const base = await resolveBase();
  const cleanTitle = String(title || '').slice(0, 200);
  const cleanBody = String(body || '');
  const now = Date.now();

  if (encrypted) {
    const pw = password || cache.password;
    if (!pw) throw new Error('A password is required to encrypt this note');
    const salt = crypto.randomBytes(16).toString('base64');
    const key = deriveKey(pw, salt);
    const blob = encryptText(key, JSON.stringify({ title: cleanTitle, body: cleanBody }));
    const fileContent = JSON.stringify({ salt, iv: blob.iv, tag: blob.tag, data: blob.data });

    let newId;
    if (id && String(id).toLowerCase().endsWith('.enc')) {
      newId = id;
    } else {
      newId = `${crypto.randomBytes(8).toString('hex')}.enc`;
      if (id) {
        try {
          const entry = await entryAtPath(`${base}/${id}`.toLowerCase());
          if (entry) await removeEntry(entry[13]);
        } catch {
          /* ignore */
        }
      }
    }
    await writeFile({ path: `${base}/${newId}`.toLowerCase(), data: fileContent, mime: 'text/plain' });
    cache.password = String(pw);
    return { id: newId, encrypted: true, updatedAt: now };
  }

  // Unencrypted: filename is the (sanitized) title.
  // Keep the title close to its original form (spaces, parentheses, etc. are valid in
  // Rotur filenames); only strip characters that cannot live in a path segment.
  const safeName = cleanTitle.toLowerCase().replace(/[\/\x00-\x1f]/g, '').trim() || 'untitled';
  let newId = `${safeName}.txt`;
  if (id && id !== newId) {
    try {
      const entry = await entryAtPath(`${base}/${id}`.toLowerCase());
      if (entry) await removeEntry(entry[13]);
    } catch {
      /* ignore */
    }
    // Avoid clobbering an unrelated existing file with the same name.
    const entries = await allEntries();
    const kids = childrenOf(entries, base).map((e) => `${e[1]}${e[0]}`.toLowerCase());
    if (kids.includes(newId.toLowerCase()) && newId.toLowerCase() !== String(id).toLowerCase()) {
      let n = 2;
      while (kids.includes(`${safeName} (${n}).txt`.toLowerCase())) n++;
      newId = `${safeName} (${n}).txt`;
    }
  }
  await writeFile({ path: `${base}/${newId}`.toLowerCase(), data: cleanBody, mime: 'text/plain' });
  return { id: newId, encrypted: false, updatedAt: now };
}

export async function deleteNote(id) {
  const base = await resolveBase();
  const entry = await entryAtPath(`${base}/${id}`.toLowerCase());
  if (!entry) throw new Error('That note no longer exists');
  await removeEntry(entry[13]);
  return { deleted: true };
}

export async function lockVault(password) {
  // Server-side locking: convert every plain .txt note into an encrypted .enc note so the
  // files stored on Rotur are the locked version, then drop the in-memory password.
  if (password) {
    try {
      const base = await resolveBase();
      const entries = await allEntries();
      const kids = childrenOf(entries, base).filter(
        (e) => e[0] !== FOLDER && String(e[0]).toLowerCase() === '.txt',
      );
      for (const e of kids) {
        const name = `${e[1]}${e[0]}`;
        const text = await readText(`${base}/${name}`.toLowerCase());
        const salt = crypto.randomBytes(16).toString('base64');
        const key = deriveKey(password, salt);
        const title = String(e[1]);
        const blob = encryptText(key, JSON.stringify({ title, body: text === null ? '' : text }));
        const fileContent = JSON.stringify({ salt, iv: blob.iv, tag: blob.tag, data: blob.data });
        const newId = `${crypto.randomBytes(8).toString('hex')}.enc`;
        await writeFile({ path: `${base}/${newId}`.toLowerCase(), data: fileContent, mime: 'text/plain' });
        const entry = await entryAtPath(`${base}/${name}`.toLowerCase());
        if (entry) await removeEntry(entry[13]);
      }
    } catch {
      /* locking still clears the client key */
    }
  }
  cache.password = null;
  return { unlocked: false };
}

export function vaultStatus() {
  return { unlocked: Boolean(cache.password), path: notesBase };
}

export function lockVaultSync() {
  cache.password = null;
  return { unlocked: false };
}

export function vaultFile() {
  return notesBase;
}
