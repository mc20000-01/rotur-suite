const $ = (id) => document.getElementById(id);

const state = { items: [], current: null, dirty: false, password: null };
let noteChecker = null;
let notePreview = null;

/* ------------------------------------------------------------------ helpers */

function formatDate(ms) {
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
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

/* ------------------------------------------------------------------ password dialog */

const pwModal = $('pw-modal');
let pwResolve = null;

function askPassword({ title, message, okLabel = 'Unlock', error = '' }) {
  $('pw-title').textContent = title;
  $('pw-message').textContent = message || '';
  $('pw-ok').textContent = okLabel;
  $('pw-error').hidden = !error;
  $('pw-error').textContent = error;
  $('pw-input').value = '';
  pwModal.hidden = false;
  $('pw-input').focus();
  return new Promise((resolve) => {
    pwResolve = resolve;
  });
}

function closePassword(value) {
  pwModal.hidden = true;
  const resolve = pwResolve;
  pwResolve = null;
  resolve?.(value);
}

function submitPassword() {
  const value = $('pw-input').value;
  if (!value) return passwordError('Enter a password.');
  if (value.length < 4) return passwordError('Use at least 4 characters.');
  closePassword(value);
}

function passwordError(message) {
  $('pw-error').textContent = message;
  $('pw-error').hidden = false;
  $('pw-input').select();
}

$('pw-ok').addEventListener('click', submitPassword);
$('pw-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') submitPassword();
});
$('pw-cancel').addEventListener('click', () => closePassword(null));
pwModal.addEventListener('click', (event) => {
  if (event.target === pwModal) closePassword(null);
});

/* ------------------------------------------------------------------ notes */

function notesSummary() {
  const total = state.items.length;
  const encrypted = state.items.filter((note) => note.encrypted).length;
  if (!total) return 'No notes yet.';
  return `${total} note${total === 1 ? '' : 's'} · ${encrypted} encrypted`;
}

function setStatus(text) {
  $('notes-status').textContent = text;
  $('notes-lock').hidden = !state.password;
}

function renderList() {
  const list = $('notes-items');
  list.innerHTML = '';
  $('notes-empty').hidden = state.items.length > 0;

  for (const note of state.items) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.className = 'note-item';
    if (state.current?.id === note.id) button.classList.add('active');

    const title = document.createElement('span');
    title.className = 'note-item-title';
    if (note.encrypted && note.locked) {
      title.classList.add('locked');
      const lock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lock.setAttribute('viewBox', '0 0 24 24');
      lock.setAttribute('fill', 'none');
      lock.setAttribute('stroke', 'currentColor');
      lock.setAttribute('stroke-width', '2');
      lock.setAttribute('stroke-linecap', 'round');
      lock.setAttribute('stroke-linejoin', 'round');
      lock.setAttribute('aria-hidden', 'true');
      lock.classList.add('icon-lock');
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('width', '18'); rect.setAttribute('height', '11');
      rect.setAttribute('x', '3'); rect.setAttribute('y', '11');
      rect.setAttribute('rx', '2'); rect.setAttribute('ry', '2');
      const shackle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      shackle.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4');
      lock.append(rect, shackle);
      title.append(lock, document.createTextNode('Locked note'));
    } else {
      title.textContent = note.title || 'Untitled note';
    }

    const date = document.createElement('span');
    date.className = 'note-item-date';
    date.textContent = `${note.encrypted ? 'encrypted · ' : ''}${formatDate(note.updatedAt)}`;

    button.append(title, date);
    button.addEventListener('click', () => openNote(note));
    li.append(button);
    list.append(li);
  }
}

async function refreshNotes() {
  try {
    state.items = await window.roturSuite.notes.list(state.password);
    hideNotice();
  } catch (error) {
    const message = String(error?.message || error);
    state.items = [];
    if (isPermissionError(message)) {
      showNotice(
        'Rotur needs file access',
        'Notes are kept in appdata inside your Rotur drive. Sign in again and keep “Files” allowed.',
      );
    } else {
      showNotice('Notes could not load', message);
    }
  }
  renderList();
  setStatus(
    state.password
      ? `Vault unlocked · ${notesSummary()}`
      : state.items.some((note) => note.encrypted)
        ? `Vault locked · ${notesSummary()}`
        : 'Encryption is off until you set a password.',
  );
}

function resetEditor() {
  state.current = null;
  state.dirty = false;
  $('notes-editor').hidden = true;
  $('notes-placeholder').hidden = false;
  // Do not leave a decrypted note sitting in the DOM once the vault is locked.
  $('note-title').value = '';
  $('note-body').value = '';
  $('note-encrypt').checked = false;
  $('note-hint').textContent = '';
  // Clear the checker backdrop and popover so no decrypted text stays visible.
  noteChecker?.clear();
  notePreview?.clear();
  renderList();
}

function fillEditor(note) {
  state.current = note;
  state.dirty = false;
  $('notes-editor').hidden = false;
  $('notes-placeholder').hidden = true;
  $('note-title').value = note.title || '';
  $('note-body').value = note.body || '';
  $('note-encrypt').checked = Boolean(note.encrypted);
  $('note-delete').hidden = !note.id;
  $('note-hint').textContent = note.encrypted ? 'Name and contents are encrypted with your password.' : '';
  noteChecker?.refresh();
  notePreview?.refresh();
  renderList();
}

async function openNote(meta) {
  if (state.dirty && !window.confirm('Discard unsaved changes?')) return;

  if (meta.id && meta.encrypted && !state.password) {
    let error = '';
    while (true) {
      const password = await askPassword({
        title: 'Unlock note',
        message: 'This note’s name and contents are encrypted.',
        error,
      });
      if (!password) return;
      try {
        await window.roturSuite.notes.unlock(password);
        state.password = password;
        break;
      } catch {
        error = 'Wrong password.';
      }
    }
    await refreshNotes();
  }

  if (!meta.id) return;

  try {
    const note = await window.roturSuite.notes.open(meta.id, state.password);
    fillEditor(note);
  } catch (error) {
    const message = String(error?.message || error);
    if (/password/i.test(message)) {
      state.password = null;
      await refreshNotes();
      window.alert('Wrong password for this note.');
    } else {
      window.alert(message);
    }
  }
}

$('note-new').addEventListener('click', () => {
  if (state.dirty && !window.confirm('Discard unsaved changes?')) return;
  fillEditor({ id: null, title: '', body: '', encrypted: Boolean(state.password) });
  $('note-title').focus();
});

$('note-encrypt').addEventListener('change', async (event) => {
  if (!event.target.checked) return; // unchecking needs no password
  if (state.password) return; // vault already unlocked

  // Vault is locked. If an encrypted note already exists, the password is fixed and we
  // must unlock with it; otherwise this is the first encrypted note and we set one.
  const hasEncrypted = state.items.some((note) => note.encrypted);
  if (hasEncrypted) {
    let error = '';
    while (true) {
      const password = await askPassword({
        title: 'Unlock vault',
        message: 'Enter your notes password so this note can be encrypted with it.',
        okLabel: 'Unlock',
        error,
      });
      if (!password) {
        event.target.checked = false;
        return;
      }
      try {
        await window.roturSuite.notes.unlock(password);
        state.password = password;
        setStatus(`Vault unlocked · ${notesSummary()}`);
        $('note-hint').textContent = 'This note will be encrypted when you save.';
        break;
      } catch {
        error = 'Wrong password.';
      }
    }
  } else {
    const password = await askPassword({
      title: 'Set a notes password',
      message: 'It encrypts note names and contents on Rotur. There is no recovery — remember it.',
      okLabel: 'Set password',
    });
    if (!password) {
      event.target.checked = false;
      return;
    }
    try {
      await window.roturSuite.notes.unlock(password);
      state.password = password;
      setStatus(`Vault unlocked · ${notesSummary()}`);
      $('note-hint').textContent = 'This note will be encrypted when you save.';
    } catch {
      event.target.checked = false;
      window.alert('Could not set that password.');
    }
  }
});

async function saveNote() {
  const current = state.current;
  if (!current) return;

  const encrypted = $('note-encrypt').checked;
  const payload = {
    id: current.id || null,
    title: $('note-title').value.trim(),
    body: $('note-body').value,
    encrypted,
    password: encrypted ? state.password : undefined,
  };

  if (encrypted && !state.password) {
    const hasEncrypted = state.items.some((note) => note.encrypted);
    let password = null;
    if (hasEncrypted) {
      let error = '';
      while (true) {
        const candidate = await askPassword({
          title: 'Unlock vault',
          message: 'Enter your notes password to encrypt and save this note.',
          okLabel: 'Unlock',
          error,
        });
        if (!candidate) return;
        try {
          await window.roturSuite.notes.unlock(candidate);
          password = candidate;
          break;
        } catch {
          error = 'Wrong password.';
        }
      }
    } else {
      const candidate = await askPassword({
        title: 'Set a notes password',
        message: 'It encrypts note names and contents on Rotur. There is no recovery — remember it.',
        okLabel: 'Encrypt and save',
      });
      if (!candidate) return;
      try {
        await window.roturSuite.notes.unlock(candidate);
        password = candidate;
      } catch {
        window.alert('Could not set that password.');
        return;
      }
    }
    state.password = password;
    payload.password = password;
    setStatus(`Vault unlocked · ${notesSummary()}`);
  }

  const button = $('note-save');
  button.disabled = true;
  try {
    const saved = await window.roturSuite.notes.save(payload);
    state.current = {
      id: saved.id,
      title: payload.title,
      body: payload.body,
      encrypted: saved.encrypted,
    };
    state.dirty = false;
    $('note-hint').textContent = saved.encrypted ? 'Saved, encrypted on Rotur.' : 'Saved to Rotur.';
    $('note-delete').hidden = false;
    await refreshNotes();
    renderList();
  } catch (error) {
    const message = String(error?.message || error);
    if (/password/i.test(message)) {
      state.password = null;
      setStatus('Vault locked · enter the password again to save.');
    }
    window.alert(message);
  } finally {
    button.disabled = false;
  }
}

$('note-save').addEventListener('click', saveNote);

$('note-delete').addEventListener('click', async () => {
  const current = state.current;
  if (!current?.id) return;
  if (!window.confirm('Delete this note from Rotur?')) return;
  try {
    await window.roturSuite.notes.remove(current.id);
    resetEditor();
    await refreshNotes();
  } catch (error) {
    window.alert(String(error?.message || error));
  }
});

$('notes-lock').addEventListener('click', async () => {
  const pw = state.password;
  try {
    await window.roturSuite.notes.lock(pw);
  } catch (error) {
    window.alert(String(error?.message || error));
  }
  state.password = null;
  resetEditor();
  await refreshNotes();
});

$('notice-action').addEventListener('click', () => {
  SuiteAuth.showSignin();
  SuiteAuth.beginSignIn();
});

for (const id of ['note-title', 'note-body']) {
  $(id).addEventListener('input', () => {
    state.dirty = true;
    if (state.current) {
      state.current.title = $('note-title').value;
      state.current.body = $('note-body').value;
    }
    $('note-hint').textContent = 'Unsaved changes.';
  });
}

function initEditorTools() {
  const textarea = $('note-body');
  if (window.TextChecker) {
    noteChecker = window.TextChecker.attach(textarea, {
      storagePrefix: 'notes.checker',
      dictionaryKey: 'rotur.checker.dictionary',
      mode: 'markdown',
      tiers: { spelling: true, grammar: true, syntax: true },
    });
  }
  if (window.NotesMarkdownPreview) {
    notePreview = window.NotesMarkdownPreview.init({
      workspace: $('note-workspace'),
      textarea,
      pane: $('note-preview-pane'),
      output: $('note-preview'),
      toggleButton: $('note-preview-toggle'),
    });
  }
}

initEditorTools();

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
      await refreshNotes();
      window.SuitePermissions.render();
    },
  });
})();
