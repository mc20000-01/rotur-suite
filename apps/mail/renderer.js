const { $, el, toast, formatDate } = window.Suite;

const state = {
  profile: null,
  box: 'inbox',
  items: [],
  selected: null,
  meta: null,
};
let composeChecker = null;

function knownPeople() {
  const people = [];
  const add = (person) => {
    if (!person) return;
    if (typeof person === 'string') {
      people.push({ username: person.replace(/^@/, '') });
      return;
    }
    people.push(person);
  };
  add(state.profile);
  add(state.meta);
  if (state.selected) {
    add(state.selected.from);
    add(state.selected.to);
  }
  for (const item of state.items || []) {
    add(item.from);
    add(item.to);
  }
  const rawTo = ($('compose-to')?.value || '').trim().replace(/^@/, '');
  if (rawTo) people.push({ username: rawTo });
  return people;
}

const BOXES = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'sent', label: 'Sent' },
  { id: 'archive', label: 'Archive' },
  { id: 'trash', label: 'Trash' },
  { id: 'all', label: 'All mail' },
];

async function mail(method, path, params) {
  const result = await window.roturSuite.mail.request(method, path, params || {});
  if (!result.ok) {
    const error = result.body?.error;
    const message = typeof error === 'string' ? error : error?.message || `rMail answered ${result.status}`;
    throw new Error(message);
  }
  return result.body?.data ?? result.body;
}

function renderTabs() {
  const tabs = $('mailbox-tabs');
  tabs.innerHTML = '';
  for (const box of BOXES) {
    const count = box.id === 'inbox' && state.meta ? state.meta.unread_count : null;
    const button = el('button', {
      class: `mailbox-btn${state.box === box.id ? ' active' : ''}`,
      onclick: () => selectBox(box.id),
    }, [el('span', { text: box.label }), count ? el('span', { class: 'count', text: String(count) }) : null]);
    tabs.append(button);
  }
}

async function loadMeta() {
  try {
    state.meta = await mail('GET', '/me');
    if (state.meta?.username && $('unread-pill')) {
      $('unread-pill').textContent = `${state.meta.unread_count || 0} unread`;
    }
    renderTabs();
  } catch (error) {
    $('mail-meta').textContent = String(error.message || error);
  }
}

async function loadList() {
  const list = $('mail-list');
  list.innerHTML = '';
  list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'Loading…' })]));
  try {
    const items = await mail('GET', '/rmails', { box: state.box, page: 1, per_page: 50 });
    state.items = Array.isArray(items) ? items : [];
    renderList();
  } catch (error) {
    list.innerHTML = '';
    list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: String(error.message || error) })]));
  }
}

function renderList() {
  const list = $('mail-list');
  list.innerHTML = '';
  if (!state.items.length) {
    list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'No rMail in this box.' })]));
    return;
  }
  for (const item of state.items) {
    const other = state.box === 'sent' ? item.to : item.from;
    const row = el('div', {
      class: `list-row${state.selected?.id === item.id ? ' active' : ''}`,
      onclick: () => openMail(item.id),
    }, [
      el('span', { class: item.is_read ? 'read-mark' : 'unread-mark' }),
      el('div', { class: 'grow' }, [
        el('div', { class: 'title', text: item.subject || '(no subject)' }),
        el('div', { class: 'sub', text: `${other?.username || 'unknown'} — ${(item.body || '').slice(0, 80)}` }),
      ]),
      el('span', { class: 'when', text: window.Suite.relativeTime(item.created_at) }),
    ]);
    list.append(row);
  }
}

async function openMail(id) {
  const read = $('mail-read');
  read.innerHTML = '';
  read.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'Opening…' })]));
  try {
    const item = await mail('GET', `/rmails/${encodeURIComponent(id)}`);
    state.selected = item;
    renderList();
    read.innerHTML = '';
    read.append(
      el('h2', { text: item.subject || '(no subject)' }),
      el('div', { class: 'meta', text: `From ${item.from?.username || '?'} to ${item.to?.username || '?'} · ${formatDate(item.created_at)}` }),
      el('div', { class: 'body', text: item.body || '' }),
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost small', text: 'Reply', onclick: () => composeTo(item.from?.username, `Re: ${item.subject || ''}`) }),
        el('button', { class: 'btn ghost small', text: 'Delete', onclick: () => removeMail(item.id) }),
      ]),
    );
    if (!item.is_read) {
      window.roturSuite.mail.request('POST', `/rmails/${encodeURIComponent(id)}/read`).catch(() => {});
      item.is_read = true;
      loadMeta();
    }
  } catch (error) {
    read.innerHTML = '';
    read.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: String(error.message || error) })]));
  }
}

async function removeMail(id) {
  if (!confirm('Delete this rMail?')) return;
  try {
    await mail('DELETE', `/rmails/${encodeURIComponent(id)}`);
    state.selected = null;
    $('mail-read').innerHTML = '';
    $('mail-read').append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'Pick an rMail to read it here.' })]));
    await loadList();
    await loadMeta();
  } catch (error) {
    toast(String(error.message || error), 'error');
  }
}

function selectBox(box) {
  state.box = box;
  state.selected = null;
  renderTabs();
  renderList();
  loadList();
}

function composeTo(to, subject) {
  $('compose-to').value = to || '';
  $('compose-subject').value = subject || '';
  $('compose-body').value = '';
  $('compose-error').hidden = true;
  $('compose-modal').hidden = false;
  composeChecker?.refresh();
  $('compose-body').focus();
}

async function sendCompose() {
  const to = $('compose-to').value.trim();
  const subject = $('compose-subject').value.trim();
  const body = $('compose-body').value;
  const errorEl = $('compose-error');
  if (!to || !subject) {
    errorEl.textContent = 'A recipient and a subject are required.';
    errorEl.hidden = false;
    return;
  }
  const button = $('compose-send');
  button.disabled = true;
  try {
    await mail('POST', '/rmails', { to, subject, body });
    $('compose-modal').hidden = true;
    composeChecker?.clear();
    toast('rMail sent.', 'ok');
    if (state.box === 'sent') await loadList();
    await loadMeta();
  } catch (error) {
    errorEl.textContent = String(error.message || error);
    errorEl.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function signedIn() {
  const { ok, body } = await window.roturSuite.call('GET', '/v3/me');
  if (ok && body) {
    state.profile = body;
    window.SuiteAuth.setProfile(body);
    if ($('version-label')) $('version-label').textContent = body.username ? `@${body.username}` : '';
  }
  await loadMeta();
  await loadList();
}

$('compose').addEventListener('click', () => composeTo('', ''));
$('refresh').addEventListener('click', () => { loadMeta(); loadList(); });
$('compose-cancel').addEventListener('click', () => { $('compose-modal').hidden = true; composeChecker?.clear(); });
$('compose-send').addEventListener('click', sendCompose);

if (window.TextChecker) {
  composeChecker = window.TextChecker.attach($('compose-body'), {
    storagePrefix: 'mail.checker',
    dictionaryKey: 'rotur.checker.dictionary',
    mode: 'plain',
    tiers: { spelling: true, grammar: true, syntax: false },
    contextCheck: window.TextChecker.createNameCheck
      ? window.TextChecker.createNameCheck(knownPeople)
      : undefined,
  });
}

window.SuiteAuth.init({ onSignedIn: async () => { await signedIn(); window.SuitePermissions.render(); } });
