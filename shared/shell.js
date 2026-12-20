/* Shared native app shell: builds the sign-in screen and app frame so each
   app's index.html and renderer stay small. Depends on shared/app.js. */
window.NativeShell = (function () {
  function boot({ title, subtitle, lead, icon = 'icon.png', accent = '#c9a8e8', onSignedIn, onSignedOut }) {
    document.body.innerHTML = `
    <section id="view-signin" class="signin-screen" hidden>
      <div class="card signin">
        <div class="brand-row">
          <img src="${icon}" alt="" />
          <div>
            <h1>${title}</h1>
            <p class="muted small">${subtitle || ''}</p>
          </div>
        </div>
        <p class="lead">${lead || 'Sign in with your shared Rotur account.'}</p>
        <button class="btn accent" id="start-signin">Sign in with Rotur</button>
        <div class="code-panel" id="code-panel" hidden>
          <div class="code-row">
            <div>
              <span class="label">Your code</span>
              <strong id="link-code">------</strong>
            </div>
            <button class="btn ghost small" id="copy-code">Copy</button>
          </div>
          <ol class="steps">
            <li>Open <strong>rotur.dev/link</strong> on this machine or your phone.</li>
            <li>Enter the code above and approve <strong>Rotur Suite</strong>.</li>
          </ol>
          <div class="row gap">
            <button class="btn accent" id="open-link">Open rotur.dev/link</button>
            <button class="btn ghost" id="cancel-signin">Cancel</button>
          </div>
          <p class="status" id="signin-status">
            <span class="spinner"></span>
            <span id="signin-status-text">Waiting for approval…</span>
          </p>
        </div>
        <p class="fineprint">No Rotur account? <a href="https://rotur.dev/auth?signup=1" data-external>Create one</a>.</p>
      </div>
    </section>
    <div id="app" hidden>
      <header class="appbar">
        <div class="brand">
          <img src="${icon}" alt="" />
          <div><strong>${title}</strong><span id="version-label"></span></div>
        </div>
        <div class="appbar-right">
          <span class="pill" id="shell-status"></span>
          <img id="avatar" class="avatar" alt="" hidden />
          <button class="btn ghost small" id="sign-out">Sign out</button>
        </div>
      </header>
      <main class="content"><div class="content-inner" id="app-body"></div></main>
    </div>`;
    window.SuiteAuth.applyAccent(accent);
    window.SuiteAuth.init({
      onSignedIn: async () => { await onSignedIn?.(); window.SuitePermissions.render(); },
      onSignedOut: () => onSignedOut?.(),
    });
  }
  return { boot };
})();
