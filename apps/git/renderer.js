const { $, el, relativeTime, toast, autoRefresh } = window.Suite;
const ORIGIN = 'https://git.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur GIT',
  subtitle: 'Git repository hosting',
  lead: 'Browse and search repositories hosted on git.rotur.dev.',
  accent: '#f2c15a',
  onSignedIn: async () => { build(); search(); autoRefresh(() => search(), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <input id="q" class="input" placeholder="Search repositories…" autocomplete="off" />
        <button id="go" class="btn accent">Search</button>
      </div>
    </div>
    <div class="cards" id="repos"></div>
    <p class="muted small" id="status"></p>`;
  $('go').addEventListener('click', search);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
}

async function search() {
  const host = $('repos');
  const status = $('status');
  const q = ($('q')?.value || '').trim();
  host.innerHTML = '';
  status.textContent = 'Loading…';
  try {
    const result = await window.roturSuite.svc({
      url: `${ORIGIN}/api/v1/repos/search?q=${encodeURIComponent(q)}&limit=30&sort=updated`,
      auth: false,
    });
    if (!result.ok) throw new Error(result.body?.message || result.body?.error || `GIT answered ${result.status}`);
    const repos = result.body?.data || result.body || [];
    status.textContent = `${repos.length} repositories`;
    for (const repo of repos) {
      const full = repo.full_name || `${repo.owner?.login || repo.owner_name || ''}/${repo.name || repo.id}`;
      const card = el('div', { class: 'card item' }, [
        el('div', { class: 'row-between' }, [
          el('h3', { class: 'wrap', text: full }),
          el('span', { class: 'pill', text: repo.private ? 'private' : 'public' }),
        ]),
        el('p', { class: 'meta', text: repo.description || 'No description' }),
        el('div', { class: 'meta', text: `${repo.stars_count ?? repo.stars ?? 0} stars · ${repo.forks_count ?? 0} forks · updated ${relativeTime(repo.updated_at || 0)}` }),
        el('div', { class: 'row gap' }, [
          el('button', { class: 'btn ghost small', text: 'Open', onclick: () => window.roturSuite.openExternal(`${ORIGIN}/${full}`) }),
          el('button', { class: 'btn ghost small', text: 'Copy clone URL', onclick: async () => {
            const url = `${ORIGIN}/${full}.git`;
            try { await navigator.clipboard.writeText(url); toast('Clone URL copied.', 'ok'); } catch { toast(url, 'ok'); }
          } }),
        ]),
      ]);
      host.append(card);
    }
    if (!repos.length) host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No repositories found.' })]));
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}
