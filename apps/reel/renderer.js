const { $, el } = window.Suite;

window.NativeShell.boot({
  title: 'Rotur Reel',
  subtitle: 'Watch videos together in sync',
  lead: 'Join a Reel watch room with your Rotur account.',
  accent: '#e07a7a',
  onSignedIn: async () => { build(); connect(); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <input id="room" class="input" placeholder="Room id (for example reel_room_123)" />
        <button id="join" class="btn accent">Join room</button>
      </div>
      <div class="toolbar" style="margin-top:8px">
        <input id="video" class="input" placeholder="Watching: video title or link" />
        <button id="activity" class="btn ghost">Share activity</button>
      </div>
      <p class="muted small" id="status">Connecting…</p>
    </div>
    <div class="card pad" id="room-info"><p class="muted">Not in a room yet.</p></div>
    <div class="card"><div class="chat-log" id="log"></div></div>`;
  $('join').addEventListener('click', async () => {
    const room = $('room').value.trim();
    if (!room) return;
    try { await window.roturSuite.invoke('reel:join', { room }); $('status').textContent = `Joined ${room}`; }
    catch (error) { $('status').textContent = String(error?.message || error); }
  });
  $('activity').addEventListener('click', async () => {
    try {
      await window.roturSuite.invoke('reel:activity', { video: $('video').value.trim(), room: $('room').value.trim() });
    } catch (error) { $('status').textContent = String(error?.message || error); }
  });
  window.roturSuite.onEvent(handleEvent);
}

async function connect() {
  $('status').textContent = 'Connecting…';
  try { await window.roturSuite.invoke('reel:connect'); $('status').textContent = 'Connected.'; }
  catch (error) { $('status').textContent = String(error?.message || error); }
}

function handleEvent({ msg }) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'ready') { $('status').textContent = 'Connected.'; return; }
  if (['room_state', 'join_ok', 'member_join', 'member_leave', 'status_update'].includes(msg.type)) {
    const box = $('room-info');
    box.innerHTML = '';
    box.append(
      el('h3', { text: `Room event: ${msg.type}` }),
      el('pre', { class: 'wrap small', text: JSON.stringify(msg.data ?? msg, null, 2).slice(0, 1200) }),
    );
  }
  $('log').prepend(el('div', { class: 'chat-msg', text: `${msg.type || 'event'}` }));
}
