const { $, el, toast } = window.Suite;
const ORIGIN = 'https://games.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Games',
  subtitle: 'Board games against friends',
  lead: 'Connect to live Rotur Games matches.',
  accent: '#9a7ad6',
  onSignedIn: async () => { build(); await connect(); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="connect" class="btn accent">Reconnect</button>
        <span class="pill" id="config"></span>
      </div>
      <p class="muted small" id="status">Connecting…</p>
    </div>
    <div class="card pad" id="match">
      <p class="muted">No match data yet.</p>
    </div>
    <div class="card"><div class="chat-log" id="log"></div></div>`;
  $('connect').addEventListener('click', connect);
  window.roturSuite.onEvent(handleEvent);
}

async function connect() {
  $('status').textContent = 'Connecting…';
  try {
    const cfg = await window.roturSuite.svc({ url: `${ORIGIN}/api/config`, headers: { 'x-games': '1' }, auth: false });
    if (cfg.ok) $('config').textContent = cfg.body?.app || 'Rotur Games';
    await window.roturSuite.invoke('games:connect');
    $('status').textContent = 'Connected.';
  } catch (error) {
    $('status').textContent = String(error?.message || error);
  }
}

function handleEvent({ msg }) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'match') {
    const match = msg.match || msg;
    const box = $('match');
    box.innerHTML = '';
    box.append(
      el('h2', { text: 'Live match' }),
      el('p', { class: 'meta', text: `Seat: ${match.your_seat ?? '—'} · Your turn: ${match.your_turn ? 'yes' : 'no'} · Rated: ${match.rated ? 'yes' : 'no'}` }),
      el('p', { class: 'meta', text: `Moves: ${match.moves?.length ?? 0}` }),
      el('pre', { class: 'wrap small', text: JSON.stringify(match.board ?? {}, null, 2).slice(0, 1500) }),
    );
    return;
  }
  const line = el('div', { class: 'chat-msg', text: `${msg.type || 'event'}${msg.error ? ': ' + msg.error : ''}` });
  $('log').prepend(line);
}
