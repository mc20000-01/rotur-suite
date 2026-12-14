const $ = (id) => document.getElementById(id);

function pretty(value) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

async function callApi(path) {
  $('response-body').textContent = 'Loading…';
  $('response-status').textContent = '…';
  $('response-status').className = 'badge';
  $('response-time').textContent = '';
  try {
    const result = await window.roturSuite.call('GET', path);
    $('response-status').textContent = result.status
      ? `${result.status} ${result.ok ? 'OK' : 'ERROR'}`
      : 'NO RESPONSE';
    $('response-status').className = `badge ${result.ok ? 'ok' : 'bad'}`;
    $('response-time').textContent = result.status ? `${result.ms} ms` : '';
    $('response-body').textContent = pretty(result.body);
    return result;
  } catch (error) {
    $('response-status').textContent = 'ERROR';
    $('response-status').className = 'badge bad';
    $('response-body').textContent = String(error?.message || error);
    return null;
  }
}

async function loadAccount() {
  const me = await SuiteAuth.reloadProfile();
  if (!me.ok) {
    $('profile-bio').textContent = 'Could not read /v3/me — the token may have been revoked.';
    return;
  }

  const profile = me.body || {};
  const bits = [];
  if (profile.credits !== undefined) bits.push(`${profile.credits} credits`);
  if (profile.created) {
    const when = new Date(profile.created);
    if (!Number.isNaN(when.getTime())) bits.push(`joined ${when.toLocaleDateString()}`);
  }
  const bio = String(profile.bio || '').replace(/\s+/g, ' ').trim();
  $('profile-bio').textContent = [bio, ...bits].filter(Boolean).join(' · ') || 'Signed in with a Rotur account token.';
  if (profile.username) {
    $('profile-link').href = `https://rotur.dev/@${encodeURIComponent(profile.username)}`;
  }

  const abilities = await window.roturSuite.call('GET', '/v3/me/abilities');
  const info = abilities.body || {};
  $('fact-token').textContent = abilities.ok ? 'valid' : 'refused';
  $('fact-token').style.color = abilities.ok ? 'var(--ok)' : 'var(--danger)';
  $('fact-kind').textContent = info.token_type || '—';
  $('fact-name').textContent = info.name || '—';
  $('fact-id').textContent = info.id || '—';

  const chips = $('permission-chips');
  chips.innerHTML = '';
  const permissions = Array.isArray(info.permissions) ? info.permissions : [];
  if (!permissions.length) {
    const empty = document.createElement('span');
    empty.className = 'chip empty';
    empty.textContent = 'no permissions on this token';
    chips.append(empty);
  }
  for (const permission of permissions) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = permission;
    chips.append(chip);
  }

  await callApi('/v3/me');
}

$('refresh-profile').addEventListener('click', loadAccount);
$('request-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const path = $('request-path').value.trim();
  if (path) callApi(path);
});
$('presets').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-path]');
  if (!button) return;
  $('request-path').value = button.dataset.path;
  callApi(button.dataset.path);
});

(async function init() {
  try {
    const info = await window.roturSuite.appInfo();
    $('version-label').textContent = info.version ? `v${info.version}` : '';
  } catch {
    /* cosmetic */
  }
  await SuiteAuth.init({ onSignedIn: async () => { await loadAccount(); window.SuitePermissions.render(); } });
})();
