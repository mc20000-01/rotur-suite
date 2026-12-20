const { $, el, autoRefresh } = window.Suite;
const DEFAULT_SERVER = 'https://chats.mistium.com';

window.NativeShell.boot({
  title: 'Rotur originChats',
  subtitle: 'Self-hosted chat you can customise',
  lead: 'Look up an originChats server and see its details.',
  accent: '#5cd6b0',
  onSignedIn: async () => { build(); load(DEFAULT_SERVER); autoRefresh(() => load($('server')?.value.trim() || DEFAULT_SERVER), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <input id="server" class="input" value="${DEFAULT_SERVER}" placeholder="https://chats.mistium.com" />
        <button id="go" class="btn accent">Load server</button>
      </div>
    </div>
    <div class="card pad" id="info"></div>
    <p class="muted small" id="status"></p>`;
  $('go').addEventListener('click', () => load($('server').value.trim()));
  $('server').addEventListener('keydown', (e) => { if (e.key === 'Enter') load($('server').value.trim()); });
}

async function load(serverUrl) {
  const status = $('status');
  const info = $('info');
  info.innerHTML = '<p class="muted">Loading…</p>';
  status.textContent = '';
  try {
    const base = new URL(serverUrl);
    if (base.protocol !== 'https:') throw new Error('Use an https server URL');
    const result = await window.roturSuite.svc({ url: `${base.origin}/info`, auth: false, cookie: false });
    if (!result.ok) throw new Error(`The server answered ${result.status}`);
    const data = result.body || {};
    const server = data.server || {};
    info.innerHTML = '';
    const head = el('div', { class: 'row gap' }, []);
    if (server.icon) {
      const img = el('img', { alt: '', width: 48, height: 48 });
      img.src = server.icon;
      img.style.borderRadius = '10px';
      head.append(img);
    }
    head.append(el('div', {}, [
      el('h2', { text: server.name || base.host }),
      el('p', { class: 'meta', text: `Owner: ${server.owner?.name || 'unknown'} · ${server.url || base.origin}` }),
    ]));
    info.append(head);
    if (data.stats) {
      const grid = el('div', { class: 'cards two', style: 'margin-top:12px' });
      grid.append(
        el('div', { class: 'card item' }, [el('div', { class: 'meta', text: 'Connected users' }), el('h3', { text: String(data.stats.connected_users ?? 0) })]),
        el('div', { class: 'card item' }, [el('div', { class: 'meta', text: 'Channels' }), el('h3', { text: String(data.stats.total_channels ?? 0) })]),
        el('div', { class: 'card item' }, [el('div', { class: 'meta', text: 'Members' }), el('h3', { text: String(data.stats.total_users ?? 0) })]),
      );
      info.append(grid);
    }
    if (data.activity) {
      info.append(el('p', { class: 'meta wrap', text: `Messages in 24h: ${data.activity.messages_24h ?? 0} · Talking in 24h: ${data.activity.talking_24h ?? 0}` }));
    }
    info.append(el('p', { class: 'meta', text: `Access: ${data.access || 'unknown'} · Auth: ${data.auth || 'unknown'}` }));
    status.textContent = 'Loaded.';
  } catch (error) {
    info.innerHTML = '';
    status.textContent = String(error?.message || error);
  }
}
