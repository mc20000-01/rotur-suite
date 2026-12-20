const { $, el, toast } = window.Suite;

const state = {
  threads: [],
  active: 'main',
  messages: new Map(), // thread -> array
  loaded: new Set(),
  more: new Set(),
  typing: new Map(), // thread -> text
  connected: false,
  stream: null, // { thread, nonce }
  request: null, // pending new-thread request id
  retryTimer: null,
};
let composerChecker = null;

window.NativeShell.boot({
  title: 'Rotur Sable',
  subtitle: 'AI assistant, free every day',
  lead: 'Chat with Sable using your shared Rotur account.',
  accent: '#f2c15a',
  onSignedIn: async () => { build(); connect(); },
  onSignedOut: () => { if (state.retryTimer) clearTimeout(state.retryTimer); },
});

/* ---------- markdown formatting (safe: escape first, then add tags) ---------- */

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderInline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  return out;
}

function renderMarkdown(text) {
  const source = String(text ?? '').replace(/\r\n/g, '\n');
  const blocks = [];
  let html = '';
  let rest = source;
  // Fenced code blocks first.
  rest = rest.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_m, lang, code) => {
    blocks.push(`<pre><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  const lines = rest.split('\n');
  let list = null;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const line of lines) {
    const codeMatch = /^\u0000(\d+)\u0000$/.exec(line.trim());
    if (codeMatch) { closeList(); html += blocks[Number(codeMatch[1])]; continue; }
    if (!line.trim()) { closeList(); continue; }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) { closeList(); const size = heading[1].length; html += `<h${size}>${renderInline(heading[2])}</h${size}>`; continue; }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) { closeList(); html += `<blockquote>${renderInline(quote[1])}</blockquote>`; continue; }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; }
      html += `<li>${renderInline(bullet[1])}</li>`;
      continue;
    }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; }
      html += `<li>${renderInline(numbered[1])}</li>`;
      continue;
    }
    closeList();
    html += `<p>${renderInline(line)}</p>`;
  }
  closeList();
  return html;
}

/* ---------- UI ---------- */

function build() {
  $('app-body').innerHTML = `
    <div class="sable-layout">
      <aside class="card sable-side">
        <h2>Chats</h2>
        <button id="new-thread" class="btn accent small">New chat</button>
        <div id="threads"></div>
      </aside>
      <section class="card sable-chat">
        <header class="sable-head">
          <strong id="chat-title">Sable</strong>
          <div class="row gap">
            <span class="pill" id="conn-status">Connecting…</span>
            <button id="reconnect" class="btn ghost small">Reconnect</button>
          </div>
        </header>
        <div class="sable-messages" id="messages"></div>
        <div class="sable-typing" id="typing" hidden><span class="spinner"></span><span id="typing-text">Sable is typing…</span></div>
        <div class="sable-composer">
          <textarea id="input" rows="1" placeholder="Message Sable… (Enter to send, Shift+Enter for a new line)"></textarea>
          <div class="sable-actions">
            <button id="send" class="btn accent">Send</button>
            <button id="stop" class="btn ghost small" hidden>Stop</button>
          </div>
        </div>
      </section>
    </div>`;
  $('send').addEventListener('click', sendMessage);
  $('stop').addEventListener('click', () => {
    window.roturSuite.invoke('sable:stop', { thread: state.active }).catch(() => {});
    state.stream = null;
    refreshStreamUi();
  });
  $('reconnect').addEventListener('click', connect);
  $('new-thread').addEventListener('click', newThread);
  $('input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); }
  });
  $('input').addEventListener('input', () => {
    const input = $('input');
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  });
  if (composerChecker) {
    composerChecker.destroy();
    composerChecker = null;
  }
  if (window.TextChecker) {
    composerChecker = window.TextChecker.attach($('input'), {
      storagePrefix: 'sable.checker',
      dictionaryKey: 'rotur.checker.dictionary',
      mode: 'markdown',
      tiers: { spelling: true, grammar: true, syntax: true },
    });
  }
  window.roturSuite.onEvent(handleEvent);
}

function threadTitle(thread) {
  if (thread.id === 'main') return thread.title || 'sable';
  return thread.title || thread.lastText || thread.id;
}

function renderThreads() {
  const host = $('threads');
  if (!host) return;
  host.innerHTML = '';
  const list = [{ id: 'main', title: 'sable', emoji: '' }, ...state.threads.filter((t) => t.id !== 'main')];
  for (const thread of list) {
    const button = el('button', {
      class: `thread-btn${thread.id === state.active ? ' active' : ''}`,
      title: threadTitle(thread),
      onclick: () => openThread(thread.id),
    });
    button.append(el('span', { text: thread.emoji || '' }), el('span', { text: threadTitle(thread) }));
    host.append(button);
  }
  const active = list.find((t) => t.id === state.active);
  $('chat-title').textContent = active ? threadTitle(active) : 'Sable';
}

function renderMessages({ keepScroll = false } = {}) {
  const host = $('messages');
  if (!host) return;
  const previous = host.scrollTop;
  const atBottom = host.scrollHeight - host.scrollTop - host.clientHeight < 80;
  host.innerHTML = '';
  const messages = state.messages.get(state.active) || [];
  if (state.more.has(state.active) && messages.length) {
    host.append(el('button', {
      class: 'btn ghost small',
      text: 'Load older messages',
      onclick: async () => {
        const oldest = messages[0];
        try { await window.roturSuite.invoke('sable:open-thread', { thread: state.active, before: oldest.id || String(oldest.ts) }); }
        catch (error) { toast(String(error?.message || error), 'error'); }
      },
      style: 'align-self:center',
    }));
  }
  if (!messages.length) {
    host.append(el('div', {
      class: 'sable-empty',
      text: state.loaded.has(state.active) ? 'No messages yet. Say hello to Sable.' : 'Loading messages…',
    }));
    return;
  }
  for (const message of messages) {
    const mine = message.from === 'you';
    const role = mine ? 'You' : message.from === 'sable' ? 'Sable' : (message.author ? `@${message.author}` : 'Participant');
    const row = el('div', { class: `msg-row ${mine ? 'you' : 'sable'}${message.pending ? ' pending' : ''}` });
    const meta = el('div', { class: 'msg-meta' }, [
      el('span', { class: 'msg-role', text: role }),
      el('span', { text: formatTime(message.ts) }),
    ]);
    const bubble = el('div', { class: 'msg-bubble' });
    if (mine) bubble.textContent = message.text || '';
    else bubble.innerHTML = renderMarkdown(message.text || '');
    if (Array.isArray(message.attachments) && message.attachments.length) {
      const names = message.attachments.map((a) => a.name).filter(Boolean).join(', ');
      if (names) bubble.append(el('div', { class: 'msg-meta', text: `Attachments: ${names}` }));
    }
    row.append(meta, bubble);
    host.append(row);
  }
  if (keepScroll) host.scrollTop = previous;
  else if (atBottom || !previous) host.scrollTop = host.scrollHeight;
}

function formatTime(ts) {
  if (!ts) return '';
  const date = new Date(Number(ts));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function setConnected(connected, text) {
  state.connected = connected;
  const pill = $('conn-status');
  if (pill) pill.textContent = text || (connected ? 'Connected' : 'Offline');
}

function refreshStreamUi() {
  const busy = Boolean(state.stream);
  if ($('stop')) $('stop').hidden = !busy;
}

function refreshTyping() {
  const box = $('typing');
  if (!box) return;
  const status = state.typing.get(state.active);
  box.hidden = !status;
  if (status) $('typing-text').textContent = status === true ? 'Sable is typing…' : `Sable: ${status}`;
}

/* ---------- actions ---------- */

async function connect() {
  setConnected(false, 'Connecting…');
  try {
    await window.roturSuite.invoke('sable:connect');
    setConnected(true, 'Connected');
  } catch (error) {
    setConnected(false, 'Offline');
    toast(String(error?.message || error), 'error');
    if (state.retryTimer) clearTimeout(state.retryTimer);
    state.retryTimer = setTimeout(connect, 5000);
  }
}

async function openThread(threadId) {
  state.active = threadId || 'main';
  renderThreads();
  refreshTyping();
  renderMessages();
  if (!state.loaded.has(state.active)) {
    try { await window.roturSuite.invoke('sable:open-thread', { thread: state.active }); }
    catch (error) { toast(String(error?.message || error), 'error'); }
  }
}

async function newThread() {
  const request = `req-${Date.now()}`;
  state.request = request;
  try { await window.roturSuite.invoke('sable:new-thread', { request }); }
  catch (error) { toast(String(error?.message || error), 'error'); }
}

async function sendMessage() {
  const input = $('input');
  const text = input.value.trim();
  if (!text) return;
  if (!state.connected) { toast('Not connected to Sable yet.', 'error'); return; }
  const nonce = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const thread = state.active;
  input.value = '';
  input.style.height = 'auto';
  composerChecker?.refresh();
  const messages = state.messages.get(thread) || [];
  messages.push({ id: nonce, nonce, ts: Date.now(), from: 'you', text, pending: true });
  state.messages.set(thread, messages.sort((a, b) => (a.ts || 0) - (b.ts || 0)));
  state.stream = { thread, nonce };
  refreshStreamUi();
  renderMessages();
  try {
    await window.roturSuite.invoke('sable:send', { thread, text, nonce });
  } catch (error) {
    state.stream = null;
    refreshStreamUi();
    toast(String(error?.message || error), 'error');
  }
}

/* ---------- server events ---------- */

function ensureMessages(thread) {
  if (!state.messages.has(thread)) state.messages.set(thread, []);
  return state.messages.get(thread);
}

function upsertMessage(thread, incoming) {
  const list = ensureMessages(thread);
  let index = list.findIndex((m) => m.id && incoming.id && m.id === incoming.id);
  if (index < 0 && incoming.nonce) index = list.findIndex((m) => m.nonce && m.nonce === incoming.nonce);
  if (index >= 0) list[index] = { ...list[index], ...incoming, pending: false };
  else list.push({ ...incoming, pending: false });
  list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  state.messages.set(thread, list);
}

function patchMessage(thread, id, set) {
  const list = ensureMessages(thread);
  const index = list.findIndex((m) => m.id === id);
  if (index >= 0) {
    list[index] = { ...list[index], ...set, pending: false };
    state.messages.set(thread, list);
  }
}

function handleEvent({ msg }) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'ready': {
      setConnected(true, 'Connected');
      state.threads = Array.isArray(msg.threads) ? msg.threads : [];
      if (msg.lastSableThread && !state.loaded.has(state.active)) state.active = msg.lastSableThread;
      renderThreads();
      openThread(state.active);
      return;
    }
    case 'history': {
      const thread = msg.thread || state.active;
      const incoming = (msg.messages || []).map((m) => ({ ...m }));
      if (msg.before) {
        const existing = ensureMessages(thread);
        const seen = new Set(incoming.map((m) => m.id));
        state.messages.set(thread, [...incoming, ...existing.filter((m) => !seen.has(m.id))].sort((a, b) => (a.ts || 0) - (b.ts || 0)));
      } else {
        state.messages.set(thread, incoming.sort((a, b) => (a.ts || 0) - (b.ts || 0)));
      }
      state.loaded.add(thread);
      if (msg.more) state.more.add(thread); else state.more.delete(thread);
      if (thread === state.active) renderMessages({ keepScroll: Boolean(msg.before) });
      return;
    }
    case 'message': {
      const thread = msg.thread || state.active;
      const message = msg.message || {};
      upsertMessage(thread, message);
      if (message.from === 'sable') {
        if (state.stream && !message.pending) { state.stream = null; refreshStreamUi(); }
        state.typing.delete(thread);
      }
      if (thread === state.active) { renderMessages(); refreshTyping(); }
      return;
    }
    case 'patch': {
      const thread = msg.thread || state.active;
      patchMessage(thread, msg.id, msg.set || {});
      if (thread === state.active) renderMessages();
      return;
    }
    case 'threads': {
      state.threads = Array.isArray(msg.threads) ? msg.threads : state.threads;
      renderThreads();
      return;
    }
    case 'thread.saved': {
      if (state.request && msg.request === state.request) {
        state.request = null;
        const id = msg.thread || msg.id;
        if (id) {
          state.loaded.add(id);
          state.messages.set(id, []);
          state.threads = [{ id, title: 'New chat' }, ...state.threads];
          openThread(id);
        }
      }
      return;
    }
    case 'typing': {
      const thread = msg.thread || state.active;
      if (msg.on) state.typing.set(thread, msg.status || true);
      else state.typing.delete(thread);
      refreshTyping();
      return;
    }
    case 'error': {
      if (msg.request && msg.request === state.request) state.request = null;
      if (msg.thread && msg.nonce) {
        const list = state.messages.get(msg.thread) || [];
        state.messages.set(msg.thread, list.filter((m) => m.nonce !== msg.nonce));
      }
      state.stream = null;
      refreshStreamUi();
      if (state.active) renderMessages();
      toast(msg.message || (msg.code === 'unauthorized' ? 'Sign in again to keep chatting.' : 'Sable error'), 'error');
      return;
    }
    case 'thread.gone': {
      if (msg.thread === state.active) openThread('main');
      return;
    }
    case 'closed': {
      setConnected(false, 'Offline');
      state.stream = null;
      refreshStreamUi();
      if (state.retryTimer) clearTimeout(state.retryTimer);
      state.retryTimer = setTimeout(connect, 3000);
      return;
    }
    default:
      return;
  }
}
