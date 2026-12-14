const { $, el, toast, formatDate } = window.Suite;

const state = { profile: null, me: null, links: [] };

async function gate(method, path, params) {
  const result = await window.roturSuite.gate.request(method, path, params || {});
  if (!result.ok) {
    const body = result.body;
    const message = typeof body?.error === 'string' ? body.error : body?.error?.message || `Gate answered ${result.status}`;
    throw new Error(message);
  }
  return result.body;
}

async function loadMe() {
  try {
    state.me = await gate('GET', '/api/me');
    if ($('gate-usage')) {
      const used = state.links.length;
      const limit = state.me?.linkLimit ?? '?';
      $('gate-usage').textContent = `${used}/${limit} links`;
    }
  } catch (error) {
    $('gate-meta').textContent = String(error.message || error);
  }
}

async function loadLinks() {
  const list = $('link-list');
  list.innerHTML = '';
  list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'Loading…' })]));
  try {
    const links = await gate('GET', '/api/links');
    state.links = Array.isArray(links) ? links : [];
    render();
    await loadMe();
  } catch (error) {
    list.innerHTML = '';
    list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: String(error.message || error) })]));
  }
}

function render() {
  const list = $('link-list');
  list.innerHTML = '';
  if (!state.links.length) {
    list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'No short links yet.' })]));
    return;
  }
  for (const link of state.links) {
    const url = `https://gate.rotur.dev/${link.id}`;
    const row = el('div', { class: 'list-row' }, [
      el('div', { class: 'grow' }, [
        el('div', { class: 'link-slug', text: `gate.rotur.dev/${link.id}` }),
        el('div', { class: 'link-to', text: link.to }),
      ]),
      el('span', { class: 'when', text: `${link.views || 0} views` }),
      el('div', { class: 'link-actions' }, [
        el('button', { class: 'btn ghost small', text: 'Copy', onclick: () => copy(url) }),
        el('button', { class: 'btn ghost small', text: 'Open', onclick: () => window.roturSuite.openExternal(url) }),
        el('button', { class: 'btn ghost small', text: 'Rename', onclick: () => renameLink(link) }),
        el('button', { class: 'btn ghost small', text: 'Delete', onclick: () => deleteLink(link) }),
      ]),
    ]);
    list.append(row);
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link copied.', 'ok');
  } catch {
    toast(text, 'ok');
  }
}

async function createLink() {
  const input = $('new-destination');
  const errorEl = $('create-error');
  errorEl.hidden = true;
  const to = input.value.trim();
  if (!to) return;
  const button = $('create-link');
  button.disabled = true;
  try {
    await gate('POST', '/api/link', { to });
    input.value = '';
    toast('Short link created.', 'ok');
    await loadLinks();
  } catch (error) {
    errorEl.textContent = String(error.message || error);
    errorEl.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function renameLink(link) {
  const next = prompt('New slug for this link:', link.id);
  if (!next || next === link.id) return;
  try {
    await gate('POST', '/api/link/rename', { id: link.id, newName: next.trim() });
    toast('Link renamed.', 'ok');
    await loadLinks();
  } catch (error) {
    toast(String(error.message || error), 'error');
  }
}

async function deleteLink(link) {
  if (!confirm(`Delete ${link.id}?`)) return;
  try {
    await gate('DELETE', '/api/link', { id: link.id });
    toast('Link deleted.', 'ok');
    await loadLinks();
  } catch (error) {
    toast(String(error.message || error), 'error');
  }
}

async function signedIn() {
  const { ok, body } = await window.roturSuite.call('GET', '/v3/me');
  if (ok && body) {
    state.profile = body;
    window.SuiteAuth.setProfile(body);
    if ($('version-label')) $('version-label').textContent = body.username ? `@${body.username}` : '';
  }
  await loadLinks();
}

$('create-link').addEventListener('click', createLink);
$('new-destination').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') createLink();
});

window.SuiteAuth.init({ onSignedIn: async () => { await signedIn(); window.SuitePermissions.render(); } });
