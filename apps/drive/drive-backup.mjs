// Local backup system for Rotur Drive.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { allEntries, childrenOf, fileRoot, normalizeLocation, readBytes, writeFile, FOLDER } from '../../shared/ofsf.mjs';

const SETTINGS = path.join(os.homedir(), '.config', 'rotur-suite', 'drive-settings.json');
const BACKUP_ROOT = path.join(os.homedir(), '.config', 'rotur-suite', 'drive-backups');

function defaultSettings() {
  return { backupEnabled: true, intervalHours: 1, retentionHourly: 4, retentionMilestone: 12, backupDir: BACKUP_ROOT };
}

export function loadSettings() {
  try { return { ...defaultSettings(), ...JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) }; }
  catch { return defaultSettings(); }
}

export function saveSettings(s) {
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2), { mode: 0o600 });
}

function backupDir() { return loadSettings().backupDir || BACKUP_ROOT; }

async function walkDrive(root, loc, out, entries) {
  const kids = childrenOf(entries, loc);
  for (const e of kids) {
    if (e[0] === FOLDER) {
      await walkDrive(root, `${loc}/${e[1]}`.toLowerCase().replace(/\/+$/, ''), out, entries);
    } else {
      const name = `${e[1]}${e[0]}`;
      let bytes = null;
      try { bytes = await readBytes(`${loc}/${name}`.toLowerCase()); } catch (err) { console.warn('skip read', loc, name, err?.message); }
      out.push({ rel: path.relative(root, `${loc}/${name}`.toLowerCase()) , loc, name, size: Number(e[11]) || (bytes ? bytes.length : 0), bytes });
    }
  }
}

export async function runBackup() {
  const settings = loadSettings();
  const dir = settings.backupDir || BACKUP_ROOT;
  fs.mkdirSync(dir, { recursive: true });
  const { root } = await (async () => {
    const info = await fileRoot();
    return { root: normalizeLocation(info.root) };
  })();
  const entries = await allEntries();
  const files = [];
  await walkDrive(root, root, files, entries);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(dir, stamp);
  fs.mkdirSync(dest, { recursive: true });

  let total = 0;
  for (const f of files) {
    const target = path.join(dest, f.rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (f.bytes) { fs.writeFileSync(target, f.bytes); total += f.bytes.length; }
    else fs.writeFileSync(target, '');
  }
  const meta = { timestamp: Date.now(), iso: stamp, size: total, fileCount: files.length };
  fs.writeFileSync(path.join(dest, 'meta.json'), JSON.stringify(meta, null, 2));
  console.log('backup created:', dest, total, 'bytes,', files.length, 'files');

  await pruneBackups(dir, settings);
  return meta;
}

export async function pruneBackups(dir, settings) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(dir, d.name, 'meta.json'), 'utf8')); } catch {}
      return { name: d.name, path: path.join(dir, d.name), meta };
    })
    .sort((a, b) => (b.meta.timestamp || 0) - (a.meta.timestamp || 0));

  const hourly = settings.retentionHourly ?? 4;
  const milestoneCap = settings.retentionMilestone ?? 12;
  const keep = new Set();
  // always keep last `hourly`
  for (let i = 0; i < Math.min(hourly, entries.length); i++) keep.add(entries[i].name);

  // milestone: size change >= 50% from previous (in time order). Keep up to milestoneCap.
  const chronological = [...entries].reverse();
  const milestones = [];
  for (let i = 1; i < chronological.length; i++) {
    const prev = chronological[i - 1].meta.size || 0;
    const cur = chronological[i].meta.size || 0;
    const base = Math.max(prev, 1);
    const change = Math.abs(cur - prev) / base;
    if (change >= 0.5) milestones.push(chronological[i].name);
  }
  // keep most recent milestoneCap milestones
  const toKeepMilestones = milestones.slice(-milestoneCap);
  for (const m of toKeepMilestones) keep.add(m);

  // always keep the newest backup
  if (entries.length) keep.add(entries[0].name);

  for (const e of entries) {
    if (!keep.has(e.name)) {
      try { fs.rmSync(e.path, { recursive: true, force: true }); } catch {}
    }
  }
}

export function listBackups() {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(dir, d.name, 'meta.json'), 'utf8')); } catch {}
      return { id: d.name, timestamp: meta.timestamp || 0, iso: meta.iso || d.name, size: meta.size || 0, fileCount: meta.fileCount || 0 };
    })
    .sort((a, b) => b.timestamp - a.timestamp);
}

export async function restoreBackup(id) {
  const dir = path.join(backupDir(), id);
  if (!fs.existsSync(dir)) throw new Error('Backup not found');
  const { root } = await (async () => {
    const info = await fileRoot();
    return { root: normalizeLocation(info.root) };
  })();
  // walk backup dir and upload each file
  const walk = (base, rel = '') => {
    const out = [];
    for (const e of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) out.push(...walk(base, r));
      else if (e.name !== 'meta.json') out.push(r);
    }
    return out;
  };
  const files = walk(dir);
  let ok = 0;
  for (const rel of files) {
    const data = fs.readFileSync(path.join(dir, rel));
    const target = `${root}/${rel}`.toLowerCase();
    await writeFile({ path: target, data, mime: 'application/octet-stream' });
    ok++;
  }
  return { restored: ok };
}

export function deleteBackup(id) {
  const dir = path.join(backupDir(), id);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  return { deleted: true };
}
