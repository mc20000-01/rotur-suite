// Rotur Drive FUSE mount: exposes your Rotur files at ~/RoturDrive.
// Usage: node scripts/mount-rotur.mjs [mountpoint]   (default ~/RoturDrive)
// Requires: fusermount, /dev/fuse, and a Rotur session (run the suite's Account app first).
import Fuse from 'fuse-native';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const MOUNT = process.argv[2] || path.join(os.homedir(), 'RoturDrive');
const SESSION = path.join(os.homedir(), '.config', 'rotur-suite', 'session.json');
const PWFILE = path.join(os.homedir(), '.config', 'rotur-suite', 'drive-password');

function token() {
  return JSON.parse(fs.readFileSync(SESSION, 'utf8')).token;
}
function password() {
  try { return fs.readFileSync(PWFILE, 'utf8').trim(); } catch { return null; }
}
const ROOT = 'origin/(c) users/sandisk'.toLowerCase();

async function apiJson(p, opts = {}) {
  const r = await fetch('https://api.rotur.dev' + p, {
    method: opts.method,
    headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { ok: r.ok, status: r.status, body };
}

// path-index -> map path (lowercase) -> uuid
let indexCache = null, indexTime = 0;
async function refreshIndex() {
  if (indexCache && Date.now() - indexTime < 10000) return indexCache;
  const r = await apiJson('/v3/files/path-index');
  if (!r.ok) throw new Error('path-index failed');
  indexCache = r.body.index || {};
  indexTime = Date.now();
  return indexCache;
}
function roturPath(mountPath) {
  const rel = mountPath === '/' ? '' : mountPath.replace(/^\/+/, '');
  const parts = rel.split('/').filter(Boolean).map(decodeURIComponent);
  return [ROOT, ...parts].join('/').toLowerCase();
}
function parentOf(rp) { return rp.slice(0, rp.lastIndexOf('/')); }
function nameOf(rp) { return rp.slice(rp.lastIndexOf('/') + 1); }

let _idxCache = null, _idxTime = 0;
async function allEntries() {
  if (_idxCache && Date.now() - _idxTime < 5000) return _idxCache;
  const r = await apiJson('/v3/files/index');
  const files = r.body?.files ?? r.body;
  if (!Array.isArray(files)) return [];
  const out = (files.length && Array.isArray(files[0])) ? files : (() => { const e=[]; for (let i=0;i+14<=files.length;i+=14) e.push(files.slice(i,i+14)); return e; })();
  _idxCache = out; _idxTime = Date.now();
  return out;
}
function children(rp) {
  // returns entries whose location == rp
  return allEntries().then((es) => es.filter((e) => String(e[2]).toLowerCase().replace(/\/+$/, '') === rp));
}

async function entryByPath(rp) {
  const es = await allEntries();
  const wanted = rp.toLowerCase().replace(/\/+$/, '');
  const found = es.find((e) => {
    const type = e[0];
    const name = String(e[1]).toLowerCase();
    const loc = String(e[2]).toLowerCase().replace(/\/+$/, '');
    const full = type === '.folder' ? `${loc}/${name}` : `${loc}/${name}${String(type).toLowerCase()}`;
    return full === wanted;
  });
  return found || null;
}

async function readBytes(rp) {
  const entry = await entryByPath(rp);
  if (!entry) return null;
  const data = entry[3];
  if (typeof data === 'string') {
    const m = /^data:([^;]+)?;base64,(.*)$/s.exec(data);
    if (m) return Buffer.from(m[2], 'base64');
    return Buffer.from(data, 'utf8');
  }
  // fallback content endpoint
  const uuid = entry[13];
  const r = await fetch('https://api.rotur.dev/v3/files/' + encodeURIComponent(uuid) + '/content', {
    headers: { Authorization: 'Bearer ' + token() }, raw: true,
  });
  if (!r.ok) return null;
  return Buffer.from(await r.arrayBuffer());
}

async function writeFileBytes(rp, buf, mime = 'application/octet-stream') {
  const slash = rp.lastIndexOf('/');
  const loc = rp.slice(0, slash);
  const base = rp.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const type = dot > 0 ? base.slice(dot) : '';
  const name = dot > 0 ? base.slice(0, dot) : base;
  const entries = await allEntries();
  const existing = entries.find((e) => String(e[2]).toLowerCase().replace(/\/+$/, '') === loc && String(e[1]).toLowerCase() === name.toLowerCase() && String(e[0]).toLowerCase() === type.toLowerCase());
  const isText = mime.startsWith('text/');
  const payload = isText ? buf.toString('utf8') : `data:${mime};base64,${buf.toString('base64')}`;
  const size = buf.length;
  const now = Date.now();
  if (existing) {
    await apiJson('/v3/files', { method: 'POST', body: { updates: [
      { command: 'UUIDr', uuid: existing[13], idx: 4, dta: payload },
      { command: 'UUIDr', uuid: existing[13], idx: 12, dta: size },
      { command: 'UUIDr', uuid: existing[13], idx: 10, dta: now },
    ] } });
  } else {
    const uuid = crypto.randomBytes(16).toString('hex');
    const entry = [type, name, loc, payload, null, 0, 0, now, now, now, '', size, [], uuid];
    const cres = await apiJson('/v3/files', { method: 'POST', body: { updates: [{ command: 'UUIDa', uuid, dta: entry }] } });
  }
}

async function removePath(rp) {
  const entry = await entryByPath(rp);
  if (!entry) return;
  await apiJson('/v3/files', { method: 'POST', body: { updates: [{ command: 'UUIDd', uuid: entry[13] }] } });
}

async function makeDir(rp) {
  const slash = rp.lastIndexOf('/');
  const loc = rp.slice(0, slash);
  const name = rp.slice(slash + 1);
  const uuid = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  const entry = ['.folder' === '.folder' ? '.folder' : '.folder', name, loc, JSON.stringify([]), null, 0, 0, now, now, now, '', 0, [], uuid];
  // fix type
  entry[0] = '.folder';
  await apiJson('/v3/files', { method: 'POST', body: { updates: [{ command: 'UUIDa', uuid, dta: entry }] } });
}

const FUSE_FOLDER = 16877; // directory mode
const FUSE_FILE = 33188;   // regular file mode

function statFor(isDir, size) {
  const now = new Date();
  return {
    mtime: now, atime: now, ctime: now,
    nlink: 1, size: size || 0,
    mode: isDir ? FUSE_FOLDER : FUSE_FILE,
    uid: process.getuid ? process.getuid() : 0,
    gid: process.getgid ? process.getgid() : 0,
  };
}

// in-memory cache: path -> Buffer (decrypted for .enc when pw available)
const cache = new Map();
const dirty = new Set();

async function fetchAndCache(rp) {
  if (cache.has(rp)) return cache.get(rp);
  let bytes = await readBytes(rp);
  if (bytes && rp.toLowerCase().endsWith('.enc')) {
    const pw = password();
    if (pw) {
      try {
        const blob = JSON.parse(bytes.toString('utf8'));
        const key = crypto.scryptSync(pw, Buffer.from(blob.salt, 'base64'), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
        const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
        d.setAuthTag(Buffer.from(blob.tag, 'base64'));
        bytes = Buffer.concat([d.update(Buffer.from(blob.data, 'base64')), d.final()]);
      } catch {}
    }
  }
  if (bytes !== null) cache.set(rp, bytes);
  return bytes;
}

const ops = {
  readdir: function (p, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        const es = await children(rp);
        const names = es.map((e) => e[0] === '.folder' ? String(e[1]) : `${e[1]}${e[0]}`);
        const stats = es.map((e) => statFor(e[0] === '.folder', Number(e[12]) || 0));
        process.nextTick(cb, 0, names, stats);
      } catch (e) {
        process.nextTick(cb, Fuse.ENOENT);
      }
    })();
  },
  getattr: function (p, cb) {
    (async () => {
      try {
        if (p === '/') return process.nextTick(cb, 0, statFor(true, 0));
        const rp = roturPath(p);
        if (cache.has(rp)) {
          const b = cache.get(rp);
          return process.nextTick(cb, 0, statFor(false, b ? b.length : 0));
        }
        const entry = await entryByPath(rp);
        if (!entry) return process.nextTick(cb, Fuse.ENOENT);
        const isDir = entry[0] === '.folder';
        const size = isDir ? 0 : (Number(entry[11]) || (entry[3] ? String(entry[3]).length : 0));
        process.nextTick(cb, 0, statFor(isDir, size));
      } catch (e) {
        process.nextTick(cb, Fuse.ENOENT);
      }
    })();
  },
  open: function (p, flags, cb) {
    process.nextTick(cb, 0, 42);
  },
  read: function (p, fd, buf, len, pos, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        const bytes = await fetchAndCache(rp);
        if (!bytes) return process.nextTick(cb, Fuse.ENOENT);
        const slice = bytes.slice(pos, pos + len);
        buf.write(slice.toString('binary'), 0, slice.length, 'binary');
        process.nextTick(cb, slice.length);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  write: function (p, fd, buf, len, pos, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        let bytes = cache.get(rp);
        if (!bytes) bytes = Buffer.alloc(0);
        // ensure size
        if (pos + len > bytes.length) {
          const nb = Buffer.alloc(pos + len);
          bytes.copy(nb);
          bytes = nb;
        }
        buf.copy(bytes, pos, 0, len);
        cache.set(rp, bytes);
        dirty.add(rp);
        process.nextTick(cb, len);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  create: function (p, mode, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        cache.set(rp, Buffer.alloc(0));
        dirty.add(rp);
        process.nextTick(cb, 0, 42);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  unlink: function (p, cb) {
    (async () => {
      try {
        await removePath(roturPath(p));
        cache.delete(roturPath(p));
        dirty.delete(roturPath(p));
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  mkdir: function (p, mode, cb) {
    (async () => {
      try {
        await makeDir(roturPath(p));
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  rmdir: function (p, cb) {
    (async () => {
      try {
        await removePath(roturPath(p));
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  rename: function (src, dst, cb) {
    (async () => {
      try {
        const srp = roturPath(src);
        const drp = roturPath(dst);
        const bytes = await fetchAndCache(srp);
        await writeFileBytes(drp, bytes || Buffer.alloc(0));
        await removePath(srp);
        cache.delete(srp); dirty.delete(srp);
        cache.set(drp, bytes); dirty.add(drp);
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  truncate: function (p, size, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        let bytes = cache.get(rp);
        if (!bytes) bytes = await fetchAndCache(rp);
        if (!bytes) bytes = Buffer.alloc(0);
        const nb = Buffer.alloc(size);
        bytes.copy(nb, 0, 0, Math.min(size, bytes.length));
        cache.set(rp, nb);
        dirty.add(rp);
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  flush: function (p, fd, cb) { process.nextTick(cb, 0); },
  fsync: function (p, fd, cb) { process.nextTick(cb, 0); },
  release: function (p, fd, cb) {
    (async () => {
      try {
        const rp = roturPath(p);
        if (dirty.has(rp)) {
          const bytes = cache.get(rp) || Buffer.alloc(0);
          // encrypt if .enc and password available
          if (rp.toLowerCase().endsWith('.enc')) {
            const pw = password();
            if (pw) {
              const salt = crypto.randomBytes(16).toString('base64');
              const key = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
              const iv = crypto.randomBytes(12);
              const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
              const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
              const origName = nameOf(rp);
              const payload = JSON.stringify({ salt, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'), name: origName.replace(/\.enc$/i, ''), mime: 'application/octet-stream' });
              await writeFileBytes(rp, Buffer.from(payload, 'utf8'), 'text/plain');
            } else {
              await writeFileBytes(rp, bytes);
            }
          } else {
            await writeFileBytes(rp, bytes);
          }
          dirty.delete(rp);
        }
        process.nextTick(cb, 0);
      } catch (e) {
        process.nextTick(cb, Fuse.EIO);
      }
    })();
  },
  statfs: function (p, cb) {
    process.nextTick(cb, 0, { bsize: 4096, frsize: 4096, blocks: 1000000, bfree: 500000, bavail: 500000, files: 100000, ffree: 50000, favail: 50000, namemax: 255 });
  },
};

fs.mkdirSync(MOUNT, { recursive: true });
const fuse = new Fuse(MOUNT, ops, { debug: false, displayFolder: true });
fuse.mount((err) => {
  if (err) { console.error('mount failed:', err); process.exit(1); }
  console.log('Rotur Drive mounted at ' + MOUNT);
  console.log('Password file:', PWFILE, password() ? '(unlocked)' : '(locked)');
});
function shutdown() {
  fuse.unmount((err) => {
    if (err) console.error('unmount failed', err);
    else console.log('unmounted');
    process.exit(0);
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
