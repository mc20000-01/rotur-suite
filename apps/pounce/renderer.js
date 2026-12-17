const { $, el, relativeTime, toast, autoRefresh } = window.Suite;
const API = 'https://api.rotur.dev';
let tab = 'for-you';
let query = '';

window.NativeShell.boot({
  title: 'Rotur Pounce',
  subtitle: 'Microblogging on Rotur',
  lead: 'Read your feed and post on Rotur.',
  accent: '#e0a54a',
  onSignedIn: async () => { build(); await load(); autoRefresh(() => load({ quiet: true })); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <h2>New post</h2>
      <textarea id="post-text" class="input" rows="3" placeholder="What is happening?"></textarea>
      <div class="toolbar" style="margin-top:8px">
        <button id="post" class="btn accent">Post</button>
        <button id="refresh" class="btn ghost">Refresh</button>
      </div>
      <p class="error-text" id="post-error" hidden></p>
    </div>
    <div class="card pad">
      <div class="toolbar">
        <input id="search" class="input" placeholder="Search posts…" autocomplete="off" />
        <button id="search-go" class="btn accent">Search</button>
      </div>
    </div>
    <div class="tabs" id="tabs" style="margin-bottom:10px">
      <button class="btn ghost small" data-tab="for-you">For you</button>
      <button class="btn ghost small" data-tab="following">Following</button>
      <button class="btn ghost small" data-tab="latest">Latest</button>
      <button class="btn ghost small" data-tab="top">Top</button>
    </div>
    <div class="cards" id="feed"></div>
    <p class="muted small" id="status"></p>`;
  $('post').addEventListener('click', createPost);
  $('refresh').addEventListener('click', () => load());
  $('search-go').addEventListener('click', runSearch);
  $('search').addEventListener('keydown', (event) => { if (event.key === 'Enter') runSearch(); });
  for (const button of $('tabs').children) {
    button.addEventListener('click', () => { tab = button.dataset.tab; query = ''; $('search').value = ''; load(); });
  }
}

function runSearch() {
  query = $('search').value.trim();
  load();
}

async function api(path, options = {}) {
  const result = await window.roturSuite.svc({ url: API + path, ...options });
  if (!result.ok) throw new Error(result.body?.error?.message || result.body?.error || result.body?.message || `Rotur answered ${result.status}`);
  return result.body;
}

function postList(body) {
  if (Array.isArray(body)) return body;
  for (const key of ['posts', 'items', 'data']) if (Array.isArray(body?.[key])) return body[key];
  return [];
}

async function load({ quiet = false } = {}) {
  const feed = $('feed');
  const status = $('status');
  if (!quiet) status.textContent = 'Loading…';
  try {
    let path;
    if (query) {
      path = `/v2/posts/search?q=${encodeURIComponent(query)}&limit=20`;
    } else {
      const paths = {
        'for-you': '/v2/feed/for-you?limit=20',
        following: '/v2/feed/following?limit=20',
        latest: '/v2/posts?limit=20',
        top: '/v2/posts/top?time_period=24h',
      };
      path = paths[tab];
    }
    const posts = postList(await api(path));
    if (!quiet) feed.innerHTML = '';
    for (const button of $('tabs').children) button.classList.toggle('active', !query && button.dataset.tab === tab);
    const cards = [];
    for (const post of posts) {
      const author = post.author?.username || post.user || post.username || 'unknown';
      const display = post.author?.display_name || author;
      const text = post.content || post.text || post.body || '';
      const when = post.timestamp || post.created_at || post.ts || 0;
      const score = post.like_count ?? post.likes ?? 0;
      const views = post.view_count ?? post.views ?? 0;
      const id = post.id || post.hash;
      const card = el('div', { class: 'card item' }, [
        el('div', { class: 'row-between' }, [
          el('h3', { text: `${display} (@${author})` }),
          el('span', { class: 'meta', text: relativeTime(when) }),
        ]),
        el('p', { class: 'wrap', text }),
        el('div', { class: 'row-between' }, [
          el('span', { class: 'meta', text: `${score} likes · ${post.reply_count ?? 0} replies · ${views} views` }),
          id ? el('div', { class: 'row gap' }, [
            el('button', { class: 'btn ghost small', text: 'Like', onclick: () => like(id) }),
            el('button', { class: 'btn ghost small', text: 'Open', onclick: () => window.roturSuite.openExternal(`https://pounce.rotur.dev/post/${id}`) }),
          ]) : null,
        ]),
      ]);
      cards.push(card);
    }
    feed.innerHTML = '';
    for (const card of cards) feed.append(card);
    if (!cards.length) feed.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: query ? 'No posts match that search.' : 'No posts here yet.' })]));
    status.textContent = query ? `${cards.length} results for “${query}”` : `${cards.length} posts`;
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}

async function createPost() {
  const errorEl = $('post-error');
  errorEl.hidden = true;
  const text = $('post-text').value.trim();
  if (!text) return;
  $('post').disabled = true;
  try {
    await api('/v2/posts', { method: 'POST', body: { content: text, via: 'Pounce' } });
    $('post-text').value = '';
    toast('Posted.', 'ok');
    await load();
  } catch (error) {
    errorEl.textContent = String(error?.message || error);
    errorEl.hidden = false;
  } finally {
    $('post').disabled = false;
  }
}

async function like(hash) {
  try {
    await api(`/v2/posts/${encodeURIComponent(hash)}/like`, { method: 'PUT', body: {} });
    toast('Liked.', 'ok');
    await load({ quiet: true });
  } catch (error) {
    toast(String(error?.message || error), 'error');
  }
}
