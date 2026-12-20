const $ = (id) => document.getElementById(id);

const state = { root: null, path: null, items: [], usage: null };

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[index]}`;
}

function formatDate(ms) {
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function relativePath() {
  if (!state.path || !state.root) return [];
  return state.path.slice(state.root.length).split('/').filter(Boolean);
}

function renderCrumbs() {
  const crumbs = $('crumbs');
  crumbs.innerHTML = '';
  const segments = relativePath();

  const rootButton = document.createElement('button');
  rootButton.className = 'crumb';
  rootButton.textContent = 'Drive';
  rootButton.addEventListener('click', () => load(state.root));
  crumbs.append(rootButton);

  let accumulated = state.root;
  segments.forEach((segment, index) => {
    accumulated += `/${segment}`;
    const separator = document.createElement('span');
    separator.className = 'crumb-sep';
    separator.textContent = '/';
    crumbs.append(separator);

    const button = document.createElement('button');
    button.className = 'crumb';
    button.textContent = segment;
    if (index === segments.length - 1) button.classList.add('current');
    else button.addEventListener('click', () => load(accumulated));
    crumbs.append(button);
  });
}

function showNotice(title, text) {
  $('notice').hidden = false;
  $('notice-title').textContent = title;
  $('notice-text').textContent = text;
}

function hideNotice() {
  $('notice').hidden = true;
}

function isPermissionError(message) {
  return /permission|files:app|file access|not allowed|forbidden/i.test(message);
}

async function load(folder) {
  try {
    const listing = await window.roturSuite.drive.list(folder || state.path || null);
    state.root = listing.root;
    state.path = listing.path;
    state.items = listing.items;
    hideNotice();
    renderCrumbs();
    renderList();
    renderMeta();
    refreshUsage();
    $('drive-sub').textContent = listing.username
      ? `Signed in as @${listing.username} · Rotur drive${state.path.slice(listing.root.length)}`
      : state.path;
  } catch (error) {
    const message = String(error?.message || error);
    state.items = [];
    renderList();
    $('drive-sub').textContent = 'Could not read the drive.';
    if (isPermissionError(message)) {
      showNotice(
        'Rotur needs file access',
        'This token was created without file permissions. Sign in again and allow Files so Drive can read and write your drive folder.',
      );
    } else {
      showNotice('Drive could not load', message);
    }
  }
}

function renderMeta() {
  const used = state.usage?.size || null;
  const files = state.items.filter((item) => !item.isFolder);
  const total = files.reduce((sum, item) => sum + (item.size || 0), 0);
  const count = state.items.length
    ? `${state.items.length} item${state.items.length === 1 ? '' : 's'} in this folder`
    : 'This folder is empty';
  $('drive-meta').textContent = [
    files.length ? `${count} · ${formatSize(total)}` : count,
    used ? `${used} used on Rotur` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

async function refreshUsage() {
  try {
    state.usage = await window.roturSuite.drive.usage();
  } catch {
    state.usage = null;
  }
  renderMeta();
}

function renderList() {
  const rows = $('drive-rows');
  rows.innerHTML = '';
  $('drive-table').hidden = state.items.length === 0;
  $('drive-empty').hidden = state.items.length > 0;

  for (const item of state.items) {
    const tr = document.createElement('tr');

    const nameCell = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'entry-name';
    const badge = document.createElement('span');
    badge.className = 'entry-badge';
    if (item.isFolder) badge.classList.add('folder-badge');
    badge.textContent = item.isFolder ? 'DIR' : item.ext || 'file';
    const label = document.createElement('button');
    label.className = 'entry-label';
    label.textContent = item.name;
    label.title = item.name;
    label.addEventListener('click', () => {
      if (item.isFolder) load(`${state.path}/${item.name}`);
      else openItem(item);
    });
    wrap.append(badge, label);
    nameCell.append(wrap);

    const sizeCell = document.createElement('td');
    sizeCell.className = 'muted small';
    sizeCell.textContent = item.isFolder ? '—' : formatSize(item.size);

    const dateCell = document.createElement('td');
    dateCell.className = 'muted small';
    dateCell.textContent = formatDate(item.modified);

    const actionCell = document.createElement('td');
    const actions = document.createElement('div');
    actions.className = 'row-actions';

    if (item.isFolder) {
      const openButton = document.createElement('button');
      openButton.className = 'link-btn';
      openButton.textContent = 'Open';
      openButton.addEventListener('click', () => load(`${state.path}/${item.name}`));
      actions.append(openButton);
    } else {
      const openButton = document.createElement('button');
      openButton.className = 'link-btn';
      openButton.textContent = 'Open';
      openButton.addEventListener('click', () => openItem(item));
      actions.append(openButton);

      const isEnc = String(item.name).toLowerCase().endsWith('.enc');
      const encButton = document.createElement('button');
      encButton.className = 'link-btn';
      encButton.textContent = isEnc ? 'Decrypt' : 'Encrypt';
      encButton.addEventListener('click', async () => {
        try {
          if (isEnc) {
            const res = await window.roturSuite.drive.decrypt(item.name, state.path);
            await load(state.path);
            window.alert(`Decrypted to ${res.id}`);
          } else {
            const res = await window.roturSuite.drive.encrypt(item.name, state.path);
            await load(state.path);
            window.alert(`Encrypted as ${res.id}`);
          }
        } catch (error) {
          window.alert(String(error?.message || error));
        }
      });
      actions.append(encButton);

      // Inbuilt text editor for text files (and decrypted content).
      const editButton = document.createElement('button');
      editButton.className = 'link-btn';
      editButton.textContent = 'Edit';
      editButton.addEventListener('click', async () => {
        if (String(item.name).toLowerCase().endsWith('.enc')) {
          try {
            const res = await window.roturSuite.drive.decrypt(item.name, state.path);
            await load(state.path);
            const newItem = state.items.find((x) => x.name === res.id);
            if (newItem) openEditor(newItem);
          } catch (error) {
            window.alert(String(error?.message || error));
          }
        } else {
          openEditor(item);
        }
      });
      actions.append(editButton);
    }

    const deleteButton = document.createElement('button');
    deleteButton.className = 'link-btn danger';
    deleteButton.textContent = 'Delete';
    deleteButton.addEventListener('click', async () => {
      if (!window.confirm(`Delete "${item.name}" from your Rotur drive?`)) return;
      try {
        await window.roturSuite.drive.remove(item.uuid);
        await load(state.path);
      } catch (error) {
        window.alert(String(error?.message || error));
      }
    });
    actions.append(deleteButton);

    actionCell.append(actions);
    tr.append(nameCell, sizeCell, dateCell, actionCell);
    rows.append(tr);
  }
}

async function openItem(item) {
  try {
    $('drive-meta').textContent = `Opening ${item.name}…`;
    const result = await window.roturSuite.drive.open({
      uuid: item.uuid,
      name: item.name,
      folder: state.path,
    });
    $('drive-meta').textContent = `Opened ${item.name} (${formatSize(result.size)}) from a local copy.`;
  } catch (error) {
    window.alert(String(error?.message || error));
  }
}

let editorItem = null;
let driveChecker = null;

function destroyDriveChecker() {
  if (!driveChecker) return;
  driveChecker.clear();
  driveChecker.destroy();
  driveChecker = null;
}

function attachDriveChecker(item) {
  destroyDriveChecker();
  if (!window.TextChecker) return;
  const name = String(item?.name || '').toLowerCase();
  const isMarkdown = /\.(md|markdown|mdx)$/.test(name);
  driveChecker = window.TextChecker.attach($('editor-body'), {
    storagePrefix: 'drive.checker',
    dictionaryKey: 'rotur.checker.dictionary',
    mode: isMarkdown ? 'markdown' : 'plain',
    tiers: { spelling: true, grammar: true, syntax: isMarkdown },
  });
}

function closeEditor() {
  destroyDriveChecker();
  $('editor-modal').hidden = true;
  editorItem = null;
}

async function openEditor(item) {
  editorItem = item;
  destroyDriveChecker();
  $('editor-title').textContent = `Edit: ${item.name}`;
  $('editor-body').value = 'Loading…';
  $('editor-modal').hidden = false;
  try {
    let bytes = null;
    if (String(item.name).toLowerCase().endsWith('.enc')) {
      bytes = await window.roturSuite.drive.readBytes(item.name, state.path);
      if (bytes) {
        // bytes is the decrypted ArrayBuffer from main? readBytes returns Buffer -> IPC serializes as ArrayBuffer
        const text = new TextDecoder().decode(bytes);
        // try parse
        try {
          const blob = JSON.parse(text);
          // if it parses as enc blob, decrypt via readDriveFileBytes already did; fallback
          $('editor-body').value = text;
        } catch {
          $('editor-body').value = text;
        }
      } else {
        $('editor-body').value = '';
      }
    } else {
      const result = await window.roturSuite.drive.open({ uuid: item.uuid, name: item.name, folder: state.path });
      // read local copy not available in renderer; instead fetch via readBytes
      const b = await window.roturSuite.drive.readBytes(item.name, state.path);
      $('editor-body').value = b ? new TextDecoder().decode(b) : '';
    }
  } catch (error) {
    $('editor-body').value = '';
    window.alert(String(error?.message || error));
  }
  if (editorItem !== item) return;
  attachDriveChecker(item);
  driveChecker?.refresh();
}

$('editor-cancel').addEventListener('click', closeEditor);

$('editor-save').addEventListener('click', async () => {
  if (!editorItem) return;
  const body = $('editor-body').value;
  const button = $('editor-save');
  button.disabled = true;
  try {
    await window.roturSuite.drive.saveText(editorItem.name, body, state.path);
    closeEditor();
    await load(state.path);
  } catch (error) {
    window.alert(String(error?.message || error));
  } finally {
    button.disabled = false;
  }
});

// Lock/unlock button
$('drive-lock').addEventListener('click', async () => {
  const btn = $('drive-lock');
  if (btn.textContent === 'Lock') {
    try {
      await window.roturSuite.drive.lock();
      btn.textContent = 'Unlock';
      window.alert('Drive locked. Encrypted (.enc) files now need the password to open.');
    } catch (error) {
      window.alert(String(error?.message || error));
    }
  } else {
    const pw = window.prompt('Enter drive password to unlock:');
    if (!pw) return;
    try {
      await window.roturSuite.drive.unlock(pw);
      btn.textContent = 'Lock';
      window.alert('Drive unlocked.');
    } catch (error) {
      window.alert(String(error?.message || error));
    }
  }
});

// init lock button state
(async () => {
  try {
    const u = await window.roturSuite.drive.unlocked();
    $('drive-lock').textContent = u ? 'Lock' : 'Unlock';
  } catch {}
})();

$('drive-mount').addEventListener('click', async () => {
  try {
    const status = await window.roturSuite.drive.mountStatus();
    if (status?.mounted) {
      const res = await window.roturSuite.drive.unmount();
      window.alert(res?.unmounted ? `Unmounted. Backup saved to ${res.backup}` : `Unmount failed: ${res?.error}`);
    } else {
      const res = await window.roturSuite.drive.mount();
      window.alert(res?.ok ? `Mounted at ${res.mount}` : `Mount failed: ${res?.error}`);
    }
    await updateMountStatus();
    // update button label
    const btn = $('drive-mount');
    const st = await window.roturSuite.drive.mountStatus();
    btn.textContent = st?.mounted ? 'Unmount' : 'Mount';
  } catch (error) {
    window.alert(String(error?.message || error));
  }
});

async function updateMountStatus() {
  try {
    const res = await window.roturSuite.drive.mountStatus();
    const el = $('mount-status');
    if (!el) return;
    if (res?.mounted) {
      el.textContent = 'Mounted';
      el.classList.add('accent-pill');
      const b = $('drive-mount'); if (b) b.textContent = 'Unmount';
    } else {
      el.textContent = 'Not mounted';
      el.classList.remove('accent-pill');
      const b = $('drive-mount'); if (b) b.textContent = 'Mount';
    }
  } catch {}
}

$('drive-sync').addEventListener('click', async () => {
  await load(state.path);
  await updateMountStatus();
});

async function refreshBackupList() {
  const list = $('backup-list');
  if (!list) return;
  list.innerHTML = 'Loading...';
  try {
    const backups = await window.roturSuite.drive.listBackups();
    if (!backups || !backups.length) { list.textContent = 'No backups yet.'; return; }
    list.innerHTML = '';
    for (const b of backups) {
      const row = document.createElement('div');
      row.className = 'row gap';
      row.style.marginBottom = '4px';
      const info = document.createElement('span');
      info.textContent = `${new Date(b.timestamp).toLocaleString()} — ${ (b.size/1024).toFixed(1) } KB, ${b.fileCount} files`;
      info.style.flex = '1';
      row.appendChild(info);
      const restore = document.createElement('button');
      restore.className = 'btn ghost small';
      restore.textContent = 'Restore';
      restore.addEventListener('click', async () => {
        if (!confirm('Restore this backup? This overwrites current drive files.')) return;
        const r = await window.roturSuite.drive.restoreBackup(b.id);
        if (r && r.error) { alert(r.error); return; }
        alert(`Restored ${r.restored} files.`);
        await load(state.path);
      });
      row.appendChild(restore);
      const del = document.createElement('button');
      del.className = 'btn ghost small';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        if (!confirm('Delete this backup?')) return;
        await window.roturSuite.drive.deleteBackup(b.id);
        await refreshBackupList();
      });
      row.appendChild(del);
      list.appendChild(row);
    }
  } catch (e) { list.textContent = 'Error: ' + (e?.message || e); }
}

$('drive-settings').addEventListener('click', async () => {
  const s = await window.roturSuite.drive.getSettings();
  $('set-backup-enabled').checked = !!s.backupEnabled;
  $('set-interval').value = s.intervalHours || 1;
  $('set-retention-hourly').value = s.retentionHourly || 4;
  $('set-retention-milestone').value = s.retentionMilestone || 12;
  $('settings-modal').hidden = false;
  await refreshBackupList();
});

$('settings-close').addEventListener('click', async () => {
  const s = {
    backupEnabled: $('set-backup-enabled').checked,
    intervalHours: Number($('set-interval').value) || 1,
    retentionHourly: Number($('set-retention-hourly').value) || 4,
    retentionMilestone: Number($('set-retention-milestone').value) || 12,
  };
  await window.roturSuite.drive.setSettings(s);
  $('settings-modal').hidden = true;
});

$('set-backup-now').addEventListener('click', async () => {
  const r = await window.roturSuite.drive.backupNow();
  if (r && r.error) { alert(r.error); return; }
  alert(`Backup created: ${ (r.size/1024).toFixed(1) } KB, ${r.fileCount} files.`);
  await refreshBackupList();
});

$('drive-lock-folder').addEventListener('click', async () => {
  const pw = await (async () => {
    // ensure password unlocked
    const unlocked = await window.roturSuite.drive.unlocked();
    if (unlocked) return true;
    const p = window.prompt('Enter drive password to lock this folder:');
    if (!p) return false;
    try { await window.roturSuite.drive.unlock(p); return true; } catch (e) { window.alert(String(e?.message||e)); return false; }
  })();
  if (!pw) return;
  const btn = $('drive-lock-folder');
  btn.disabled = true;
  try {
    await window.roturSuite.drive.lockFolder(state.path);
    window.alert('Folder locked (all files encrypted).');
    await load(state.path);
  } catch (error) {
    window.alert(String(error?.message || error));
  } finally {
    btn.disabled = false;
  }
});

$('drive-unlock-folder').addEventListener('click', async () => {
  const unlocked = await window.roturSuite.drive.unlocked();
  if (!unlocked) {
    const p = window.prompt('Enter drive password to unlock this folder:');
    if (!p) return;
    try { await window.roturSuite.drive.unlock(p); } catch (e) { window.alert(String(e?.message||e)); return; }
  }
  const btn = $('drive-unlock-folder');
  btn.disabled = true;
  try {
    const res = await window.roturSuite.drive.unlockFolder(state.path);
    const changed = res?.changed ?? 0;
    window.alert(changed ? `Unlocked ${changed} encrypted file(s).` : 'Nothing was locked here, so nothing changed.');
    await load(state.path);
  } catch (error) {
    window.alert(String(error?.message || error));
  } finally {
    btn.disabled = false;
  }
});

// Auto-start prompt
(async () => {
  try {
    const status = await window.roturSuite.drive.mountStatus();
    if (status?.mounted) { await updateMountStatus(); return; }
    const pref = window.localStorage.getItem('rotur-drive-autostart');
    if (pref === 'no') { await updateMountStatus(); return; }
    if (pref === 'yes') {
      await window.roturSuite.drive.autoMount();
      await updateMountStatus();
      return;
    }
    // ask once
    const want = window.confirm('Mount Rotur Drive at ~/RoturDrive automatically?');
    window.localStorage.setItem('rotur-drive-autostart', want ? 'yes' : 'no');
    if (want) {
      await window.roturSuite.drive.autoMount();
    }
    await updateMountStatus();
  } catch {}
})();

$('upload').addEventListener('click', async () => {
  const button = $('upload');
  button.disabled = true;
  try {
    const result = await window.roturSuite.drive.upload(state.path);
    await load(state.path);
    if (result.added.length) {
      $('drive-meta').textContent = `Uploaded ${result.added.length} file${result.added.length === 1 ? '' : 's'} to Rotur.`;
    }
  } catch (error) {
    window.alert(String(error?.message || error));
  } finally {
    button.disabled = false;
  }
});

$('notice-action').addEventListener('click', () => {
  SuiteAuth.showSignin();
  SuiteAuth.beginSignIn();
});

/* new folder dialog */
const folderModal = $('folder-modal');

$('new-folder').addEventListener('click', () => {
  $('folder-name').value = '';
  $('folder-error').hidden = true;
  folderModal.hidden = false;
  $('folder-name').focus();
});

function closeFolderModal() {
  folderModal.hidden = true;
}

$('folder-cancel').addEventListener('click', closeFolderModal);
folderModal.addEventListener('click', (event) => {
  if (event.target === folderModal) closeFolderModal();
});

async function createFolder() {
  const name = $('folder-name').value.trim();
  if (!name) {
    $('folder-error').textContent = 'Give the folder a name.';
    $('folder-error').hidden = false;
    return;
  }
  try {
    await window.roturSuite.drive.mkdir(state.path, name);
    closeFolderModal();
    await load(state.path);
  } catch (error) {
    $('folder-error').textContent = String(error?.message || error);
    $('folder-error').hidden = false;
  }
}

$('folder-create').addEventListener('click', createFolder);
$('folder-name').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') createFolder();
});

(async function init() {
  try {
    const info = await window.roturSuite.appInfo();
    $('version-label').textContent = info.version ? `v${info.version}` : '';
  } catch {
    /* cosmetic */
  }
  await SuiteAuth.init({
    onSignedIn: async () => {
      await SuiteAuth.reloadProfile();
      await load(null);
      window.SuitePermissions.render();
    },
  });
})();
