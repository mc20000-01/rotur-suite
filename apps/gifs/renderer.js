const { $, el, autoRefresh } = window.Suite;
const BASE = 'https://gifs.originchats.com';

window.NativeShell.boot({
  title: 'Rotur Gifs',
  subtitle: 'GIF search for originChats',
  lead: 'Search and copy GIFs with your shared Rotur account.',
  accent: '#f28ba8',
  onSignedIn: async () => { build(); search(); autoRefresh(() => search(), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <input id="q" class="input" placeholder="Search GIFs…" autocomplete="off" />
        <button id="go" class="btn accent">Search</button>
      </div>
    </div>
    <div class="gif-grid" id="grid"></div>
    <p class="muted small" id="meta"></p>`;
  $('go').addEventListener('click', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
}

async function search() {
  const grid = $('grid');
  const meta = $('meta');
  const q = ($('q')?.value || '').trim();
  grid.innerHTML = '<p class="muted small">Loading…</p>';
  meta.textContent = '';
  try {
    const url = `${BASE}/api/gifs?q=${encodeURIComponent(q)}&limit=24&offset=0`;
    const result = await window.roturSuite.svc({ url });
    if (!result.ok) throw new Error(result.body?.error || `Gifs answered ${result.status}`);
    const gifs = result.body?.gifs || [];
    grid.innerHTML = '';
    meta.textContent = `${gifs.length} GIFs`;
    if (!gifs.length) { grid.append(el('p', { class: 'muted', text: 'No GIFs found.' })); return; }
    for (const gif of gifs.slice(0, 24)) {
      const img = el('img', { alt: gif.title || 'GIF' });
      img.src = await window.roturSuite.svcBinary({ url: `${BASE}/api/gif/${encodeURIComponent(gif.id)}`, auth: true, type: 'image/gif' }).catch(() => '');
      if (!img.src) continue;
      img.title = gif.title || gif.id;
      img.addEventListener('click', async () => {
        const link = `${BASE}/gif/${gif.id}`;
        try { await navigator.clipboard.writeText(link); window.Suite.toast('GIF link copied.', 'ok'); } catch { window.Suite.toast(link, 'ok'); }
      });
      grid.append(img);
    }
    if (!grid.children.length) grid.append(el('p', { class: 'muted', text: 'GIFs could not be loaded.' }));
  } catch (error) {
    grid.innerHTML = '';
    grid.append(el('p', { class: 'muted', text: String(error?.message || error) }));
  }
}
