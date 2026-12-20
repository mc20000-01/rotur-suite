const { $, el, bytes, toast } = window.Suite;
const ORIGIN = 'https://connect.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Connect',
  subtitle: 'Remote access to your computers',
  lead: 'Check your Connect session and devices.',
  accent: '#8ba4ff',
  onSignedIn: async () => { build(); await load(); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="refresh" class="btn accent">Refresh</button>
      </div>
      <p class="muted small" id="status"></p>
    </div>
    <div class="cards two" id="devices"></div>
    <div class="card pad" id="log"></div>`;
  $('refresh').addEventListener('click', load);
  window.roturSuite.onEvent(handleEvent);
}

async function load() {
  const status = $('status');
  status.textContent = 'Loading…';
  $('devices').innerHTML = '';
  try {
    await window.roturSuite.svcSession('connect.rotur.dev', 'rotur-connect', '/api/session').catch(() => {});
    const session = await window.roturSuite.svc({ url: `${ORIGIN}/api/session` });
    const scope = session.body?.data || session.body || {};
    status.textContent = `Signed in as ${scope.username || 'Rotur user'}`;
    const bw = scope.bandwidth;
    if (bw) {
      for (const [label, used, limit] of [['Today', bw.dayBytes, bw.dayLimit], ['This month', bw.monthBytes, bw.monthLimit]]) {
        if (used === undefined) continue;
        $('devices').append(el('div', { class: 'card item' }, [
          el('div', { class: 'meta', text: `${label} bandwidth` }),
          el('h3', { text: `${bytes(used)} / ${limit ? bytes(limit) : '—'}` }),
        ]));
      }
    }
    try {
      await window.roturSuite.invoke('connect:ws');
    } catch (error) {
      $('log').append(el('p', { class: 'muted small', text: String(error?.message || error) }));
    }
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}

function handleEvent({ msg }) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'ready' || msg.devices) {
    const devices = msg.devices || [];
    const host = $('devices');
    host.innerHTML = '';
    for (const device of devices) {
      host.append(el('div', { class: 'card item' }, [
        el('div', { class: 'row-between' }, [
          el('h3', { text: device.name || device.deviceId || 'Device' }),
          el('span', { class: 'pill', text: device.online ? 'online' : 'offline' }),
        ]),
        el('p', { class: 'meta', text: `${device.os || ''} · forwards: ${device.forwards?.length ?? 0} · shares: ${device.shares?.length ?? 0}` }),
        el('p', { class: 'meta', text: `caps: ${(device.caps || []).join(', ')}` }),
      ]));
    }
    if (!devices.length) host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No devices online.' })]));
    return;
  }
  toast(String(msg.error || msg.message || msg.type || 'event'), 'ok');
}
