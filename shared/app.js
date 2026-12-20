/* One shared base for every Rotur Suite app: sign-in UI, API calls, theme and small helpers. */
window.SuiteAuth = (function () {
  const $ = (id) => document.getElementById(id);

  let handlers = {};
  let lastLink = null;
  let pollTimer = null;
  let profile = null;

  const signinScreen = () => $('view-signin');
  const appShell = () => $('app');

  function showSignin() {
    if (signinScreen()) signinScreen().hidden = false;
    if (appShell()) appShell().hidden = true;
  }

  function showApp() {
    if (signinScreen()) signinScreen().hidden = true;
    if (appShell()) appShell().hidden = false;
  }

  function setStatus(text, kind) {
    const el = $('signin-status');
    if (!el) return;
    $('signin-status-text').textContent = text;
    el.className = `status ${kind || ''}`.trim();
    const spinner = el.querySelector('.spinner');
    if (spinner) spinner.hidden = Boolean(kind);
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  async function pollOnce() {
    if (!lastLink) return;
    let result;
    try {
      result = await window.roturSuite.poll();
    } catch (error) {
      stopPolling();
      setStatus(String(error?.message || error), 'error');
      return;
    }
    if (result.state === 'linked') {
      stopPolling();
      setStatus('Linked. Welcome back.', 'done');
      await signedIn();
      return;
    }
    if (result.state === 'expired' || result.state === 'error') {
      stopPolling();
      setStatus(result.error || 'That code expired. Start again.', 'error');
      $('code-panel').hidden = true;
      $('start-signin').disabled = false;
      return;
    }
    const secondsLeft = Math.max(0, Math.round((lastLink.expiresAt - Date.now()) / 1000));
    setStatus(
      `Waiting for approval… code expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`,
    );
  }

  async function beginSignIn() {
    const button = $('start-signin');
    button.disabled = true;
    $('code-panel').hidden = false;
    $('link-code').textContent = '------';
    setStatus('Asking Rotur for a code…');
    try {
      lastLink = await window.roturSuite.signIn();
      $('link-code').textContent = lastLink.code;
      setStatus('Waiting for approval…');
      stopPolling();
      pollTimer = setInterval(pollOnce, 3000);
    } catch (error) {
      setStatus(String(error?.message || error), 'error');
      button.disabled = false;
    }
  }

  function cancelSignIn() {
    stopPolling();
    lastLink = null;
    $('code-panel').hidden = true;
    $('start-signin').disabled = false;
    setStatus('');
    window.roturSuite.cancel();
  }

  async function signedIn() {
    showApp();
    if (profile) applyAccent(profile.theme?.accent);
    await handlers.onSignedIn?.();
  }

  function writeProfile() {
    if (!profile) return;
    const name = profile.display_name || profile.username || 'Rotur account';
    if ($('profile-name')) $('profile-name').textContent = name;
    if ($('profile-handle')) $('profile-handle').textContent = profile.username ? `@${profile.username}` : '';
    if (profile.pfp) {
      for (const id of ['avatar', 'profile-pfp']) {
        const image = $(id);
        if (image) {
          image.src = profile.pfp;
          image.hidden = false;
        }
      }
    }
    if ($('profile-bio')) {
      $('profile-bio').textContent = String(profile.bio || '').replace(/\s+/g, ' ').trim() || 'Signed in with Rotur';
    }
  }

  const DEFAULT_ACCENT = '#c9a8e8';

  function applyAccent(hex) {
    const accent = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : DEFAULT_ACCENT;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const root = document.documentElement.style;
    root.setProperty('--accent', accent);
    root.setProperty('--accent-ink', luminance > 0.55 ? '#0a0a0c' : '#ffffff');
    root.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.12)`);
    root.setProperty('--accent-border', `rgba(${r}, ${g}, ${b}, 0.28)`);
  }

  // Called with the cached /v3/me payload so every app can dress in the account's colours.
  function setProfile(me) {
    profile = me;
    applyAccent(me?.theme?.accent);
    writeProfile();
  }

  async function reloadProfile() {
    const result = await window.roturSuite.call('GET', '/v3/me');
    if (result.ok && result.body) setProfile(result.body);
    return result;
  }

  async function init(options) {
    handlers = options || {};
    applyAccent(DEFAULT_ACCENT);

    $('start-signin')?.addEventListener('click', beginSignIn);
    $('cancel-signin')?.addEventListener('click', cancelSignIn);
    $('open-link')?.addEventListener('click', () => {
      window.roturSuite
        .openExternal(lastLink?.url || 'https://rotur.dev/link')
        .catch((error) => setStatus(String(error?.message || error), 'error'));
    });
    $('copy-code')?.addEventListener('click', async () => {
      if (!lastLink) return;
      const button = $('copy-code');
      try {
        await navigator.clipboard.writeText(lastLink.code);
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Select it';
      }
      setTimeout(() => (button.textContent = 'Copy'), 1200);
    });
    $('sign-out')?.addEventListener('click', async () => {
      stopPolling();
      await window.roturSuite.signOut();
      profile = null;
      showSignin();
      handlers.onSignedOut?.();
    });

    for (const link of document.querySelectorAll('a[data-external]')) {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        const href = link.getAttribute('href');
        if (href && href !== '#') window.roturSuite.openExternal(href);
      });
    }

    try {
      if (await window.roturSuite.signedIn()) {
        profile = null;
        showApp();
        await handlers.onSignedIn?.();
      } else {
        showSignin();
      }
    } catch (error) {
      console.error('[SuiteAuth] init failed', error);
      showSignin();
      setStatus(String(error?.message || error), 'error');
    }
  }

  return {
    init,
    signedIn,
    beginSignIn,
    showSignin,
    showApp,
    setStatus,
    setProfile,
    applyAccent,
    reloadProfile,
  };
})();

/* ---------- shared Lucide icon renderer (used by every app) ---------- */
window.SuiteIcons = (function () {
  let queued = false;

  function render() {
    if (!window.lucide || typeof window.lucide.createIcons !== 'function') return;
    if (!document.querySelector('i[data-lucide]')) return;
    try {
      window.lucide.createIcons();
    } catch {
      /* keep the rest of the page working */
    }
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render();
    });
  }

  function observe() {
    render();
    if (window.MutationObserver) {
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.addedNodes && mutation.addedNodes.length) {
            schedule();
            return;
          }
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe);
  else observe();

  return { render, schedule };
})();

/* ---------- shared helpers used by every app's renderer ---------- */

window.Suite = (function () {
  const $ = (id) => document.getElementById(id);

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child == null) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const api = (method, path, body) => window.roturSuite.call(method, path, body);
  const openExternal = (url) => window.roturSuite.openExternal(url);

  function relativeTime(ms) {
    if (!ms) return '—';
    const diff = Date.now() - Number(ms);
    const mins = Math.round(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(Number(ms)).toLocaleDateString();
  }

  function formatDate(ms) {
    if (!ms) return '—';
    return new Date(Number(ms)).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function bytes(n) {
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
    return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
  }

  let toastTimer = null;
  function toast(message, kind) {
    let box = $('suite-toast');
    if (!box) {
      box = el('div', { id: 'suite-toast', class: 'toast' });
      document.body.append(box);
    }
    box.textContent = message;
    box.className = `toast show ${kind || ''}`.trim();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.className = 'toast'; }, 2800);
  }

  function empty(message) {
    return el('div', { class: 'empty-state' }, [el('p', { class: 'muted', text: message })]);
  }

  function busy(button, on) {
    if (!button) return;
    button.disabled = Boolean(on);
    button.classList.toggle('is-busy', Boolean(on));
  }

  function escape(text) {
    return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Reload data when the window gains focus or after an interval, never only on click.
  function autoRefresh(fn, intervalMs = 60000) {
    let busy = false;
    const run = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try { await fn(); } catch { /* keep the old view */ } finally { busy = false; }
    };
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
    const timer = setInterval(run, intervalMs);
    return () => { clearInterval(timer); window.removeEventListener('focus', run); };
  }

  return { $, el, api, openExternal, relativeTime, formatDate, bytes, toast, empty, busy, escape, autoRefresh };
})();

/* ---------- permissions banner (shared by every app) ---------- */
window.SuitePermissions = (function () {
  const NICE = {
    'account:view': 'read your profile',
    'account:settings': 'read your settings',
    'account:email': 'read your email addresses',
    'files:view': 'view your files',
    'files:manage': 'manage your files',
    'notifications:view': 'read notifications',
    'friends:view': 'see your friends',
    'mail:read': 'read your mail',
    'mail:send': 'send mail',
    'validators:generate': 'prove your sign-in to Rotur services',
    'posts:view': 'see your feed and posts',
  };

  function ensureHost() {
    let host = document.getElementById('perm-banner');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'perm-banner';
    host.className = 'perm-banner';
    host.hidden = true;
    const app = document.getElementById('app');
    if (app) app.prepend(host);
    return host;
  }

  async function render() {
    let report;
    try {
      report = await window.roturSuite.permissions();
    } catch {
      return;
    }
    const host = ensureHost();
    if (!report || !report.missing || !report.missing.length) {
      host.hidden = true;
      return;
    }
    host.hidden = false;
    host.innerHTML = '';
    const text = document.createElement('div');
    text.className = 'perm-text';
    const missing = report.missing.map((p) => NICE[p] || p).join(', ');
    text.innerHTML = '<strong>Missing permissions.</strong> This account has not granted: ' + missing + '.';
    const button = document.createElement('button');
    button.className = 'btn accent small';
    button.textContent = 'Grant permissions';
    button.addEventListener('click', request);
    host.append(text, button);
  }

  async function request() {
    if (window.SuiteAuth) {
      window.SuiteAuth.showSignin();
      window.SuiteAuth.beginSignIn();
    }
  }

  return { render, request };
})();
