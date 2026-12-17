import { app, BrowserWindow, ipcMain } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const cwd = process.cwd();
const target = process.argv[process.argv.length - 1];
const dir = path.join(cwd, 'apps', target);
const mode = process.argv.includes('--show') ? 'show' : 'headless';

const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.webmanifest':'application/manifest+json; charset=utf-8','.map':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.wasm':'application/wasm'};
function startStaticServer(rootDir) {
  const root = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = decodeURIComponent(u.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        let file = path.resolve(path.join(root, '.' + rel));
        if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          const idx = path.join(file, 'index.html');
          if (fs.existsSync(idx)) file = idx; else { res.writeHead(404); res.end('Not found'); return; }
        }
        const data = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      } catch (e) { res.writeHead(500); res.end(String(e?.message || e)); }
    });
    server.listen(0, '127.0.0.1', () => { const addr = server.address(); resolve({ server, origin: `http://127.0.0.1:${addr.port}` }); });
    server.on('error', reject);
  });
}

function registerStubs() {
  const stubs = {
    'auth:signed-in': async () => false,
    'auth:start': async () => ({ code: 'TEST01', url: 'https://rotur.dev/auth?link_code=TEST01', expiresAt: Date.now()+600000 }),
    'auth:poll': async () => ({ state: 'pending' }),
    'auth:cancel': async () => {},
    'auth:sign-out': async () => ({ signedIn: false }),
    'api:call': async () => ({ ok: false, status: 401, body: { error: 'test mode' }, ms: 1 }),
    'shell:open': async () => true,
    'app:info': async () => ({ version: 'test', authBase: 'https://rotur.dev', packaged: false, permissions: [] }),
    'session:identity': async () => null,
    'auth:token': async () => null,
    'permissions:check': async () => ({ requested: [], granted: [], missing: [], known: [] }),
    'service:call': async () => ({ ok: false, status: 501, body: { error: 'test' } }),
    'app:close': async () => true,
    'mail:request': async () => ({ ok: false, status: 401, body: { error: 'test' } }),
    'gate:request': async () => ({ ok: false, status: 401, body: { error: 'test' } }),
    'beam:save': async () => ({ saved: false }),
    'drive:list': async () => ({ files: [] }),
    'drive:read': async () => ({ content: '' }),
    'drive:write': async () => ({ ok: true }),
    'drive:delete': async () => ({ ok: true }),
    'notes:list': async () => [],
    'notes:read': async () => ({ content: '' }),
    'notes:write': async () => ({ ok: true }),
    'notes:delete': async () => ({ ok: true }),
    'svc:request': async () => ({ ok: false, status: 501, body: { error: 'test mode' } }),
    'svc:session': async () => ({ ok: false }),
    'svc:has-session': async () => false,
    'svc:binary': async () => '',
    'app:invoke': async () => ({}),
  };
  for (const [name, fn] of Object.entries(stubs)) {
    try { ipcMain.handle(name, fn); } catch {}
  }
}

function isLocalWebApp() {
  const main = fs.readFileSync(path.join(dir, 'main.mjs'), 'utf8');
  return main.includes('runLocalApp');
}

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('ozone-platform', process.env.WAYLAND_DISPLAY ? 'wayland' : 'x11');

app.whenReady().then(async () => {
  const msgs = [];
  const preload = path.join(dir, 'preload.cjs');
  const opts = { show: mode === 'show', width: 1000, height: 700, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } };
  if (fs.existsSync(preload)) opts.webPreferences.preload = preload;
  if (mode !== 'show') opts.show = false;
  const win = new BrowserWindow(opts);

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => { if (level >= 2 || /error|uncaught|TypeError|ReferenceError/i.test(message)) msgs.push({level,message,line,sourceId}); });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => msgs.push({type:'fail',code,desc,url}));
  win.webContents.on('render-process-gone', (_e,d)=>msgs.push({type:'gone',reason:String(d?.reason)}));

  let server = null;
  try {
    if (isLocalWebApp()) {
      const webdist = path.join(dir, 'webdist');
      const localIndex = path.join(webdist, 'app', 'index.html');
      const rootIndex = path.join(webdist, 'index.html');
      if (fs.existsSync(localIndex) || fs.existsSync(rootIndex)) {
        const s = await startStaticServer(webdist);
        server = s.server;
        const entry = fs.existsSync(localIndex) ? `${s.origin}/app/index.html` : `${s.origin}/index.html`;
        await win.loadURL(entry);
      } else {
        const main = fs.readFileSync(path.join(dir,'main.mjs'),'utf8');
        const m = main.match(/targetUrl:\s*'([^']+)'/);
        if (m) await win.loadURL(m[1]);
        else throw new Error('no webdist and no targetUrl');
      }
    } else {
      registerStubs();
      await win.loadFile(path.join(dir, 'index.html'));
    }

    await new Promise(r=>setTimeout(r, 2500));
    const result = await win.webContents.executeJavaScript(`(() => {
      const q=(s)=>document.querySelector(s);
      const vis=(el)=>{ if(!el) return null; const r=el.getBoundingClientRect(); const st=getComputedStyle(el); return {hidden:el.hidden,display:st.display,vis:st.visibility,opacity:st.opacity,w:Math.round(r.width),h:Math.round(r.height),text:(el.innerText||'').trim().slice(0,200)}; };
      const bodyText=(document.body?.innerText||'').trim();
      return {title:document.title,url:location.href,ready:document.readyState,bodyLen:bodyText.length,bodyText:bodyText.slice(0,350),bg:getComputedStyle(document.body).backgroundColor,signin:vis(q('#view-signin')),appView:vis(q('#app,[id=app]')),hasSuite:!!window.Suite,hasSuiteAuth:!!window.SuiteAuth,hasAPI:!!window.roturSuite,childCount:document.body?.children?.length||0};
    })()`);

    const problems = [];
    if (!result.title && !result.bodyLen) problems.push('empty-page');
    if (result.url === 'about:blank') problems.push('about:blank');
    if (result.bodyLen < 2) problems.push('empty-body');
    if (result.signin && result.appView) {
      const signinVisible = !result.signin.hidden && result.signin.display !== 'none';
      const appVisible = !result.appView.hidden && result.appView.display !== 'none';
      if (!signinVisible && !appVisible) problems.push('both-views-hidden');
    }
    const fatal = msgs.filter(m => m.type==='fail' || m.type==='gone' || (m.level>=3 && !/favicon|third-party|DevTools/i.test(m.message||'')));
    // keep only app-relevant
    const badFatal = fatal.filter(m => !String(m.message||m.desc||'').includes('favicon'));
    if (badFatal.some(m=>m.type==='gone')) problems.push('renderer-gone');
    // fail-load for main document is bad
    if (badFatal.some(m=>m.type==='fail' && (m.url||'').includes('/app/index.html'))) problems.push('main-doc-load-failed');

    console.log(JSON.stringify({target, ok: problems.length===0, problems, result, fatal: badFatal.slice(-10)}));
  } catch (e) {
    console.log(JSON.stringify({target, ok:false, error:String(e), msgs: msgs.slice(-20)}));
  } finally {
    if (server) try { server.close(); } catch {}
    app.exit(0);
  }
});
setTimeout(()=>{ console.log(JSON.stringify({target, ok:false, error:'timeout'})); app.exit(1); }, 25000);
