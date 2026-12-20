const { $, el, relativeTime, toast, autoRefresh } = window.Suite;
const ORIGIN = 'https://forums.rotur.dev';
let bodyChecker = null;
const knownPeople = new Map();

function rememberPerson(person) {
  const username = person?.username || person?.user;
  if (!username) return;
  knownPeople.set(String(username).toLowerCase(), {
    username,
    displayName: person.display_name || person.displayName || person.name || undefined,
  });
}

window.NativeShell.boot({
  title: 'Rotur Forums',
  subtitle: 'Community forums with voting',
  lead: 'Browse communities, read posts and join the discussion.',
  accent: '#8ba4ff',
  onSignedIn: async () => { build(); await connect(); autoRefresh(() => loadFeed(), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="refresh" class="btn accent">Refresh</button>
        <span class="pill" id="who"></span>
      </div>
    </div>
    <div class="card pad">
      <h2>New post</h2>
      <div class="toolbar">
        <input id="community" class="input" placeholder="Community (for example AskRotur)" />
        <input id="title" class="input" placeholder="Title" />
      </div>
      <textarea id="body" class="input" rows="3" placeholder="Write your post…" style="margin-top:8px"></textarea>
      <div class="toolbar" style="margin-top:8px"><button id="create" class="btn accent">Post</button></div>
    </div>
    <div class="cards" id="feed"></div>
    <p class="muted small" id="status"></p>`;
  $('refresh').addEventListener('click', loadFeed);
  $('create').addEventListener('click', createPost);
  if (bodyChecker) {
    bodyChecker.destroy();
    bodyChecker = null;
  }
  if (window.TextChecker && $('body')) {
    bodyChecker = window.TextChecker.attach($('body'), {
      storagePrefix: 'forums.checker',
      dictionaryKey: 'rotur.checker.dictionary',
      mode: 'plain',
      tiers: { spelling: true, grammar: true, syntax: false },
      contextCheck: window.TextChecker.createNameCheck
        ? window.TextChecker.createNameCheck(() => Array.from(knownPeople.values()))
        : undefined,
    });
  }
}

async function api(path, options = {}) {
  const result = await window.roturSuite.svc({
    url: ORIGIN + path,
    ...options,
    headers: { 'x-forums': '1', ...(options.headers || {}) },
  });
  if (!result.ok) throw new Error(result.body?.error || result.body?.message || `Forums answered ${result.status}`);
  return result.body;
}

async function connect() {
  try {
    await window.roturSuite.svcSession('forums.rotur.dev', 'rotur-forums');
  } catch (error) {
    $('status').textContent = `Forum sign-in: ${error?.message || error}`;
  }
  try {
    const me = await api('/api/me');
    $('who').textContent = `@${me.username} · ${me.aura ?? 0} aura`;
  } catch { /* optional */ }
  await loadFeed();
}

async function loadFeed() {
  const feed = $('feed');
  feed.innerHTML = '';
  $('status').textContent = 'Loading…';
  try {
    const data = await api('/api/feed/all?page=1&sort=new');
    const posts = data.posts || [];
    $('status').textContent = `${posts.length} posts`;
    for (const post of posts) {
      rememberPerson(post.author || { username: post.username });
      const author = post.author?.username || post.username || 'unknown';
      const community = post.community?.title || post.community?.name || post.community || '';
      const card = el('div', { class: 'card item' }, [
        el('div', { class: 'row-between' }, [
          el('h3', { class: 'wrap', text: post.title || post.id }),
          el('span', { class: 'meta', text: relativeTime(post.created_at || 0) }),
        ]),
        el('div', { class: 'meta', text: `${community ? 'r/' + community : ''} · @${author}` }),
        post.body ? el('p', { class: 'wrap', text: String(post.body).slice(0, 240) }) : null,
        el('div', { class: 'row gap' }, [
          el('span', { class: 'pill', text: `${post.score ?? 0} points` }),
          el('span', { class: 'pill', text: `${post.comments ?? 0} comments` }),
          el('button', { class: 'btn ghost small', text: 'Vote', onclick: () => vote(post.id) }),
          el('button', { class: 'btn ghost small', text: 'Comments', onclick: () => showComments(post) }),
        ]),
      ]);
      feed.append(card);
    }
    if (!posts.length) feed.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No posts yet.' })]));
    bodyChecker?.recheck();
  } catch (error) {
    $('status').textContent = String(error?.message || error);
  }
}

async function vote(id) {
  try {
    await api(`/api/posts/${encodeURIComponent(id)}/vote`, { method: 'PUT', body: { value: 1 } });
    toast('Voted.', 'ok');
    await loadFeed();
  } catch (error) { toast(String(error?.message || error), 'error'); }
}

async function createPost() {
  const community = $('community').value.trim().replace(/^r\//, '');
  const title = $('title').value.trim();
  const body = $('body').value.trim();
  if (!community || !title) return toast('Enter a community and a title.', 'error');
  try {
    await api(`/api/communities/${encodeURIComponent(community)}/posts`, {
      method: 'POST', body: { title, body, kind: 'text', image: null, url: null },
    });
    $('title').value = '';
    $('body').value = '';
    bodyChecker?.refresh();
    toast('Posted.', 'ok');
    await loadFeed();
  } catch (error) { toast(String(error?.message || error), 'error'); }
}

async function showComments(post) {
  try {
    const data = await api(`/api/posts/${encodeURIComponent(post.id)}/comments`);
    const comments = Array.isArray(data) ? data : (data.comments || []);
    for (const comment of comments) rememberPerson(comment.author || { username: comment.username });
    bodyChecker?.recheck();
    const box = el('div', { class: 'card pad' }, [
      el('div', { class: 'row-between' }, [
        el('strong', { text: `Comments on ${post.title || post.id}` }),
        el('button', { class: 'btn ghost small', text: 'Close', onclick: () => box.remove() }),
      ]),
      ...comments.slice(0, 50).map((c) => el('p', { class: 'wrap small', text: `${'  '.repeat(c.depth || 0)}@${c.author?.username || c.username || 'user'}: ${c.body || c.text || ''}` })),
      comments.length ? null : el('p', { class: 'muted', text: 'No comments yet.' }),
    ]);
    $('feed').prepend(box);
  } catch (error) { toast(String(error?.message || error), 'error'); }
}
