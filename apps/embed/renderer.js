const { $, el, relativeTime } = window.Suite;
const ORIGIN = 'https://embed.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur Embed',
  subtitle: 'Rotur widgets for your website',
  lead: 'Inspect comment threads, polls and reactions from Rotur Embed.',
  accent: '#5cd6b0',
  onSignedIn: async () => { build(); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <input id="thread" class="input" placeholder="Thread id" />
        <button id="comments" class="btn accent">Comments</button>
        <button id="reactions" class="btn ghost">Reactions</button>
      </div>
      <div class="toolbar" style="margin-top:8px">
        <input id="poll" class="input" placeholder="Poll id" />
        <button id="load-poll" class="btn accent">Load poll</button>
      </div>
    </div>
    <div class="cards" id="result"></div>
    <p class="muted small" id="status"></p>`;
  $('comments').addEventListener('click', () => load(`/api/comments?thread=${encodeURIComponent($('thread').value.trim())}`, 'Comments'));
  $('reactions').addEventListener('click', () => load(`/api/reactions?thread=${encodeURIComponent($('thread').value.trim())}`, 'Reactions'));
  $('load-poll').addEventListener('click', () => load(`/api/poll?id=${encodeURIComponent($('poll').value.trim())}`, 'Poll'));
}

async function load(path, label) {
  const host = $('result');
  const status = $('status');
  host.innerHTML = '';
  status.textContent = `Loading ${label.toLowerCase()}…`;
  try {
    await window.roturSuite.svcSession('embed.rotur.dev', 'rotur-embed').catch(() => {});
    const result = await window.roturSuite.svc({ url: ORIGIN + path });
    if (!result.ok) throw new Error(result.body?.error || `Embed answered ${result.status}`);
    const data = result.body;
    status.textContent = '';
    if (label === 'Comments') {
      const comments = Array.isArray(data) ? data : (data.comments || []);
      for (const comment of comments) {
        host.append(el('div', { class: 'card item' }, [
          el('div', { class: 'row-between' }, [
            el('strong', { text: comment.username || comment.author || comment.user || 'user' }),
            el('span', { class: 'meta', text: relativeTime(comment.created_at || comment.ts || 0) }),
          ]),
          el('p', { class: 'wrap', text: comment.body || comment.text || comment.content || '' }),
        ]));
      }
      if (!comments.length) host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No comments on this thread.' })]));
    } else if (label === 'Reactions') {
      const entries = Array.isArray(data) ? data : Object.entries(data?.counts || data?.reactions || data || {});
      for (const entry of entries) {
        const [name, count] = Array.isArray(entry) ? entry : [entry.emoji || entry.name, entry.count];
        if (typeof count === 'object') continue;
        host.append(el('div', { class: 'card item row-between' }, [el('strong', { text: String(name) }), el('span', { class: 'pill', text: String(count) })]));
      }
      if (!host.children.length) host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No reactions on this thread.' })]));
    } else {
      const options = data?.options || data?.poll?.options || [];
      host.append(el('div', { class: 'card pad' }, [
        el('h3', { text: data?.question || data?.title || data?.poll?.question || 'Poll' }),
        el('p', { class: 'meta', text: `${data?.total_votes ?? data?.total ?? 0} votes` }),
        ...options.map((option) => el('p', { class: 'wrap', text: `${option.text || option.label || option.name || option.option}: ${option.votes ?? option.count ?? 0}` })),
      ]));
    }
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}
