const { $, el } = window.Suite;
let pending = null;

window.NativeShell.boot({
  title: 'Rotur Sable',
  subtitle: 'AI assistant, free every day',
  lead: 'Chat with Sable using your shared Rotur account.',
  accent: '#e0a54a',
  onSignedIn: async () => { build(); connect(); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card">
      <div class="chat-log" id="log"></div>
      <div class="pad">
        <div class="toolbar">
          <input id="msg" class="input" placeholder="Message Sable…" autocomplete="off" />
          <button id="send" class="btn accent">Send</button>
          <button id="reconnect" class="btn ghost">Reconnect</button>
        </div>
        <p class="muted small" id="status">Connecting…</p>
      </div>
    </div>`;
  $('send').addEventListener('click', sendMessage);
  $('msg').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMessage(); });
  $('reconnect').addEventListener('click', connect);
  window.roturSuite.onEvent(handleEvent);
}

async function connect() {
  $('status').textContent = 'Connecting…';
  try {
    await window.roturSuite.invoke('sable:connect');
    $('status').textContent = 'Connected.';
  } catch (error) {
    $('status').textContent = String(error?.message || error);
  }
}

function addBubble(text, mine) {
  const bubble = el('div', { class: `chat-msg${mine ? ' me' : ''}`, text });
  $('log').append(bubble);
  $('log').scrollTop = $('log').scrollHeight;
  return bubble;
}

async function sendMessage() {
  const input = $('msg');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  addBubble(text, true);
  pending = addBubble('…', false);
  try {
    await window.roturSuite.invoke('sable:send', { text, thread: null });
  } catch (error) {
    pending.textContent = String(error?.message || error);
    pending = null;
  }
}

function appendDelta(chunk) {
  if (!pending) pending = addBubble('', false);
  if (pending.textContent === '…') pending.textContent = '';
  pending.textContent += chunk;
  $('log').scrollTop = $('log').scrollHeight;
}

function handleEvent({ msg }) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'ready') { $('status').textContent = 'Connected.'; return; }
  if (msg.type === 'error') { if (pending) pending.textContent = msg.error || msg.message || 'Sable error'; pending = null; $('status').textContent = msg.error || msg.message || 'Error'; return; }
  if (msg.type === 'closed') { $('status').textContent = 'Disconnected.'; return; }
  const chunk = msg.delta ?? (typeof msg.text === 'string' && msg.type !== 'send' ? msg.text : null);
  if (typeof chunk === 'string' && chunk) appendDelta(chunk);
  if (msg.type === 'done' || msg.type === 'end' || msg.type === 'message') {
    if (msg.text && !chunk) appendDelta(String(msg.text));
    pending = null;
  }
}
