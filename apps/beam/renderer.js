const { $, el, toast, bytes } = window.Suite;

const state = {
  rotur: null,
  beam: null,
  peers: [],
  incoming: null,
  received: [],
  connected: false,
};

function setStatus(text, live) {
  const pill = $('beam-status');
  if (!pill) return;
  pill.textContent = text;
  pill.classList.toggle('accent-pill', Boolean(live));
}

function renderPeers() {
  const list = $('peer-list');
  list.innerHTML = '';
  if (!state.peers.length) {
    list.append(el('div', { class: 'empty-state' }, [
      el('p', { class: 'muted', text: state.connected ? 'No other devices found yet.' : 'Not connected.' }),
    ]));
  }
  const select = $('peer-select');
  select.innerHTML = '';
  for (const peer of state.peers) {
    list.append(el('div', { class: 'list-row' }, [
      el('span', { class: `dot${peer.online === false ? '' : ' live'}` }),
      el('div', { class: 'grow' }, [
        el('div', { class: 'peer-device', text: peer.device || peer.name || 'Device' }),
        el('div', { class: 'peer-kind', text: peer.platform || peer.kind || 'Rotur device' }),
      ]),
      el('button', {
        class: 'btn ghost small', text: 'Send file',
        onclick: () => { $('peer-select').value = peer.peer_id; $('file-input').click(); },
      }),
    ]));
    select.append(el('option', { value: peer.peer_id, text: peer.device || peer.name || peer.peer_id }));
  }
}

function renderReceived() {
  const list = $('received-list');
  list.innerHTML = '';
  if (!state.received.length) {
    list.append(el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: 'Files you receive appear here.' })]));
    return;
  }
  for (const item of state.received) {
    list.append(el('div', { class: 'list-row received-row' }, [
      el('div', { class: 'grow' }, [
        el('div', { class: 'name', text: item.name }),
        el('div', { class: 'from', text: `${bytes(item.size)} from ${item.from || 'a device'}` }),
      ]),
      el('button', { class: 'btn ghost small', text: 'Save', onclick: () => saveReceived(item) }),
    ]));
  }
}

async function saveReceived(item) {
  try {
    const buffer = await item.blob.arrayBuffer();
    const result = await window.roturSuite.beam.save(item.name, new Uint8Array(buffer));
    if (result?.saved) toast('Saved.', 'ok');
  } catch (error) {
    toast(String(error.message || error), 'error');
  }
}

async function connectBeam() {
  const token = await window.roturSuite.token();
  if (!token) return;
  if (state.beam) {
    try { state.beam.disconnect(); } catch { /* ignore */ }
    state.beam = null;
  }
  const Rotur = window.Rotur;
  if (!Rotur) {
    setStatus('Beam SDK missing');
    return;
  }
  state.rotur = new Rotur({ token });
  state.beam = state.rotur.beam;

  state.beam.on('status', (status) => {
    state.connected = status === 'connected';
    setStatus(status === 'connected' ? 'Connected' : status, state.connected);
  });
  state.beam.on('peers', (peers) => {
    state.peers = Array.isArray(peers) ? peers : [];
    renderPeers();
  });
  state.beam.on('incoming', (request) => {
    state.incoming = request;
    $('incoming-text').textContent = `${request.name || 'A file'} (${bytes(request.size)}) from ${request.fromName || 'a device'}`;
    $('incoming-modal').hidden = false;
  });
  state.beam.on('file', async ({ file, fromName }) => {
    state.received.unshift({ name: file.name || 'file', size: file.size || 0, blob: file, from: fromName });
    renderReceived();
    toast(`Received ${file.name || 'a file'}.`, 'ok');
  });
  state.beam.on('transfer', (transfer) => {
    if (transfer?.state) $('transfer-status').textContent = `${transfer.state}${transfer.progress != null ? ` ${Math.round(transfer.progress * 100)}%` : ''}`;
  });
  state.beam.on('error', (error) => {
    $('send-error').textContent = String(error?.message || error);
    $('send-error').hidden = false;
  });

  state.beam.connect();
  setStatus('Connecting…');
}

async function sendFiles() {
  const peerId = $('peer-select').value;
  const files = $('file-input').files;
  const errorEl = $('send-error');
  errorEl.hidden = true;
  if (!peerId) { errorEl.textContent = 'Pick a device first.'; errorEl.hidden = false; return; }
  if (!files || !files.length) { errorEl.textContent = 'Choose a file.'; errorEl.hidden = false; return; }
  try {
    const id = state.beam.sendFiles(peerId, Array.from(files));
    $('transfer-status').textContent = id ? 'Waiting for the other device to accept…' : 'Could not start the transfer.';
  } catch (error) {
    errorEl.textContent = String(error.message || error);
    errorEl.hidden = false;
  }
}

$('reconnect').addEventListener('click', connectBeam);
$('send-file').addEventListener('click', sendFiles);
$('incoming-accept').addEventListener('click', async () => {
  $('incoming-modal').hidden = true;
  if (state.incoming) {
    try { await state.beam.accept(state.incoming.id); } catch (error) { toast(String(error.message || error), 'error'); }
  }
  state.incoming = null;
});
$('incoming-decline').addEventListener('click', () => {
  $('incoming-modal').hidden = true;
  if (state.incoming) state.beam.decline(state.incoming.id);
  state.incoming = null;
});

async function signedIn() {
  const { ok, body } = await window.roturSuite.call('GET', '/v3/me');
  if (ok && body) {
    window.SuiteAuth.setProfile(body);
    if ($('version-label')) $('version-label').textContent = body.username ? `@${body.username}` : '';
  }
  await connectBeam();
}

window.SuiteAuth.init({ onSignedIn: async () => { await signedIn(); window.SuitePermissions.render(); } });
