const { $, el, autoRefresh } = window.Suite;
const ORIGIN = 'https://devfund.rotur.dev';

window.NativeShell.boot({
  title: 'Rotur devFund',
  subtitle: 'Crowdfund apps and features',
  lead: 'See funded petitions and track progress on devFund.',
  accent: '#e0a54a',
  onSignedIn: async () => { build(); await connect(); autoRefresh(() => load(), 90000); },
});

function build() {
  $('app-body').innerHTML = `
    <div class="card pad">
      <div class="toolbar">
        <button id="refresh" class="btn accent">Refresh</button>
        <span class="pill" id="me-pill"></span>
      </div>
      <div class="cards two" id="stats"></div>
    </div>
    <div class="cards" id="petitions"></div>
    <div class="card pad" id="detail" hidden></div>
    <p class="muted small" id="status"></p>`;
  $('refresh').addEventListener('click', load);
}

async function api(path) {
  const result = await window.roturSuite.svc({ url: ORIGIN + path });
  if (!result.ok) throw new Error(result.body?.error || `devFund answered ${result.status}`);
  return result.body;
}

async function connect() {
  await window.roturSuite.svcSession('devfund.rotur.dev', 'rotur-devfund').catch(() => {});
  await load();
}

async function load() {
  const status = $('status');
  status.textContent = 'Loading…';
  try {
    const [me, stats, list] = await Promise.all([
      api('/api/me').catch(() => null),
      api('/api/stats').catch(() => null),
      api('/api/petitions?filter=all&sort=funded'),
    ]);
    $('me-pill').textContent = me?.username ? `@${me.username} · ${me.balance ?? 0} credits` : '';
    const statsHost = $('stats');
    statsHost.innerHTML = '';
    if (stats) {
      for (const [key, value] of Object.entries(stats)) {
        statsHost.append(el('div', { class: 'card item' }, [
          el('div', { class: 'meta', text: key.replaceAll('_', ' ') }),
          el('h3', { text: String(value) }),
        ]));
      }
    }
    const petitions = Array.isArray(list) ? list : (list.petitions || []);
    const host = $('petitions');
    host.innerHTML = '';
    for (const petition of petitions) {
      const raised = petition.total_credits ?? petition.raised ?? petition.escrow ?? 0;
      const goal = petition.goal_credits ?? petition.goal ?? petition.target ?? 0;
      const pct = petition.progress_pct ?? (goal ? Math.min(100, Math.round((Number(raised) / Number(goal)) * 100)) : 0);
      host.append(el('div', { class: 'card item' }, [
        el('div', { class: 'row-between' }, [
          el('h3', { class: 'wrap', text: petition.title || petition.name || `Petition ${petition.id}` }),
          el('span', { class: 'pill', text: petition.status || '' }),
        ]),
        el('p', { class: 'meta', text: `${raised} / ${goal || 'no goal'} credits · ${pct ?? 0}% funded · ${petition.backers ?? 0} backers` }),
        el('div', { class: 'row gap' }, [
          el('button', { class: 'btn ghost small', text: 'Details', onclick: () => showDetail(petition.id) }),
        ]),
      ]));
    }
    if (!petitions.length) host.append(el('div', { class: 'card pad' }, [el('p', { class: 'muted', text: 'No petitions found.' })]));
    status.textContent = '';
  } catch (error) {
    status.textContent = String(error?.message || error);
  }
}

async function showDetail(id) {
  const box = $('detail');
  box.hidden = false;
  box.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const data = await api(`/api/petition/${encodeURIComponent(id)}`);
    const petition = data.petition || data;
    box.innerHTML = '';
    box.append(
      el('div', { class: 'row-between' }, [
        el('h2', { class: 'wrap', text: petition.title || petition.name || `Petition ${id}` }),
        el('button', { class: 'btn ghost small', text: 'Close', onclick: () => { box.hidden = true; } }),
      ]),
      el('p', { class: 'wrap', text: petition.description || petition.body || petition.summary || '' }),
      el('p', { class: 'meta', text: `Status: ${petition.status || 'unknown'} · Raised: ${petition.total_credits ?? petition.raised ?? 0} / ${petition.goal_credits ?? petition.goal ?? 'no goal'} credits` }),
      el('p', { class: 'meta', text: `By @${petition.creator_username || 'unknown'} · Backers: ${petition.backers ?? petition.backer_count ?? 0}${petition.developer_username ? ` · Developer: @${petition.developer_username}` : ''}` }),
    );
  } catch (error) {
    box.innerHTML = '';
    box.append(el('p', { class: 'muted', text: String(error?.message || error) }));
  }
}
